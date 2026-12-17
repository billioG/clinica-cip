-- Auditoría de seguridad 2026-12-17
-- Cierra caminos por los que alguien con sesión (o sin ella) podía saltarse
-- las reglas de caja usando la API directamente en vez de la app.

------------------------------------------------------------------
-- 1. Visitantes sin sesión (anon): no tocan ninguna tabla, vista ni función
------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;

do $$
declare f record;
begin
  for f in
    select p.oid, p.oid::regprocedure sig, n.nspname,
           has_function_privilege('authenticated', p.oid, 'EXECUTE') auth_x
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public','privado') and p.prokind = 'f'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    -- conservar lo que hoy puede usar quien inició sesión, pero de forma explícita
    if f.auth_x then execute format('grant execute on function %s to authenticated', f.sig); end if;
    execute format('grant execute on function %s to service_role', f.sig);
    execute format('revoke execute on function %s from public, anon', f.sig);
  end loop;
end $$;
alter default privileges in schema public revoke execute on functions from public, anon;
alter default privileges in schema privado revoke execute on functions from public, anon;

------------------------------------------------------------------
-- 2. Cobros: solo por registrar_cobro (antes se podía insertar un cobro
--    con cualquier total y sin corte directamente por la API)
------------------------------------------------------------------
drop policy if exists crear_cobros on cobros;
drop policy if exists crear_cobro_det on cobro_detalle;
revoke insert on cobros, cobro_detalle from authenticated;
alter function public.registrar_cobro(uuid, metodo_pago, text, jsonb) security definer;

------------------------------------------------------------------
-- 3. Cortes de caja: se abren y cierran solo con corte_abierto / cerrar_corte
--    (antes recepción podía crear cortes "cerrados" falsos, y cerrar_corte
--     fallaba para recepción por la política)
------------------------------------------------------------------
drop policy if exists crear_corte on cortes_caja;
drop policy if exists cerrar_corte on cortes_caja;
create policy corregir_corte on cortes_caja for update to authenticated
  using (privado.mi_rol() = 'administrador') with check (privado.mi_rol() = 'administrador');
revoke insert on cortes_caja from authenticated;
alter function public.corte_abierto() security definer;

create or replace function public.cerrar_corte(p_efectivo_contado numeric, p_observaciones text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if p_efectivo_contado is null or p_efectivo_contado < 0 then raise exception 'Escribe cuánto efectivo contaste'; end if;
  v := corte_abierto();  -- valida que el usuario tenga rol activo
  update cortes_caja set efectivo_contado = p_efectivo_contado, observaciones = p_observaciones, cerrado_en = now()
   where id = v and responsable = auth.uid() and cerrado_en is null;
  if not found then raise exception 'El corte ya estaba cerrado'; end if;
  return v;
end $$;

------------------------------------------------------------------
-- 4. Conteo a ciegas también en la API: el efectivo esperado de un corte
--    abierto solo lo ve el administrador
------------------------------------------------------------------
create or replace view public.cuadre_diario with (security_invoker = true) as
 SELECT cc.id AS corte_id, cc.fecha, cc.responsable,
    (COALESCE(sum(c.total) FILTER (WHERE c.metodo = 'efectivo'::metodo_pago AND NOT c.anulado), 0::numeric)
      - (SELECT COALESCE(sum(e.monto), 0::numeric) FROM egresos e
          WHERE e.sale_de_caja AND NOT e.anulado AND e.registrado_por = cc.responsable AND e.fecha = cc.fecha)) AS efectivo_esperado,
    cc.efectivo_contado,
    (cc.efectivo_contado - (COALESCE(sum(c.total) FILTER (WHERE c.metodo = 'efectivo'::metodo_pago AND NOT c.anulado), 0::numeric)
      - (SELECT COALESCE(sum(e.monto), 0::numeric) FROM egresos e
          WHERE e.sale_de_caja AND NOT e.anulado AND e.registrado_por = cc.responsable AND e.fecha = cc.fecha))) AS diferencia_efectivo,
    COALESCE(sum(c.total) FILTER (WHERE c.metodo = 'pos'::metodo_pago AND NOT c.anulado), 0::numeric) AS pos_registrado,
    (SELECT COALESCE(sum(tb.monto), 0::numeric) FROM transacciones_banco tb WHERE tb.fecha::date = cc.fecha) AS pos_banco
   FROM cortes_caja cc LEFT JOIN cobros c ON c.corte_id = cc.id
  WHERE cc.cerrado_en IS NOT NULL OR privado.mi_rol() = 'administrador'::rol_usuario
  GROUP BY cc.id;
revoke all on public.cuadre_diario from anon;

------------------------------------------------------------------
-- 5. Gastos pagados con efectivo de la caja: quien no es admin solo puede
--    registrarlos con fecha de hoy (antes podía bajar el efectivo esperado de
--    días ya cerrados). Los demás gastos pueden llevar cualquier fecha.
------------------------------------------------------------------
drop policy if exists crear_egresos on egresos;
create policy crear_egresos on egresos for insert to authenticated
  with check (privado.mi_rol() is not null and registrado_por = auth.uid()
              and (privado.mi_rol() = 'administrador' or not sale_de_caja
                   or fecha = (now() at time zone 'America/Guatemala')::date));

------------------------------------------------------------------
-- 6. Inventario: los movimientos y lotes solo entran por las funciones
--    (venta, registrar_compra, dar_de_baja), no a mano por la API
------------------------------------------------------------------
drop policy if exists crear_movs on movimientos_inventario;
drop policy if exists crear_lotes on lotes;
revoke insert on movimientos_inventario, lotes from authenticated;
alter function public.dar_de_baja(uuid, integer, text, tipo_movimiento) security definer;

create or replace function public.registrar_compra(p_producto_id uuid, p_cantidad integer, p_costo_unitario numeric, p_vence_en date,
  p_proveedor text default null, p_registrar_egreso boolean default true, p_sale_de_caja boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_lote uuid; v_nombre text; v_rol rol_usuario := privado.mi_rol();
begin
  if v_rol is null or v_rol not in ('recepcion','administrador') then raise exception 'Sin permiso'; end if;
  if p_cantidad is null or p_cantidad <= 0 then raise exception 'Cantidad inválida'; end if;
  if p_costo_unitario is not null and p_costo_unitario < 0 then raise exception 'Costo inválido'; end if;
  select nombre into v_nombre from productos where id = p_producto_id;
  if v_nombre is null then raise exception 'Producto no encontrado'; end if;
  insert into lotes(producto_id, cantidad, vence_en) values (p_producto_id, p_cantidad, p_vence_en) returning id into v_lote;
  insert into movimientos_inventario(producto_id, lote_id, tipo, cantidad, motivo, hecho_por, costo_unitario)
  values (p_producto_id, v_lote, 'entrada', p_cantidad, 'Compra' || coalesce(' a ' || p_proveedor, ''), auth.uid(), p_costo_unitario);
  if p_costo_unitario is not null and p_costo_unitario > 0 then
    update productos set costo = p_costo_unitario where id = p_producto_id;
    if p_registrar_egreso then
      insert into egresos(categoria, descripcion, proveedor, monto, sale_de_caja, registrado_por)
      values ('Compra de medicamentos', p_cantidad || ' × ' || v_nombre, p_proveedor, p_cantidad * p_costo_unitario, p_sale_de_caja, auth.uid());
    end if;
  end if;
  return v_lote;
end $$;

------------------------------------------------------------------
-- 7. Descuentos: solo el administrador los aprueba (antes recepción podía
--    cambiar descuento_estado a 'aprobado' ella misma) y cambiar de médico
--    no sirve para cobrar menos que la tarifa sin autorización
------------------------------------------------------------------
create or replace function privado.cita_monto_controlado()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_tarifa numeric; v_cambia boolean; v_admin boolean; v_usuario boolean;
begin
  select tarifa_consulta into v_tarifa from medicos where id = new.medico_id;
  v_admin := privado.mi_rol() = 'administrador';
  v_usuario := auth.uid() is not null;  -- null = sistema (WhatsApp / service_role)
  v_cambia := tg_op = 'INSERT' or new.monto <> old.monto;

  if tg_op = 'UPDATE' and v_usuario and not coalesce(v_admin, false) then
    if not v_cambia and (new.descuento_estado is distinct from old.descuento_estado
        or new.descuento_resuelto_por is distinct from old.descuento_resuelto_por
        or new.descuento_resuelto_en is distinct from old.descuento_resuelto_en) then
      raise exception 'Solo el administrador autoriza descuentos';
    end if;
    if new.medico_id is distinct from old.medico_id and not v_cambia and new.monto <> v_tarifa then
      raise exception 'Al cambiar de médico ajusta el monto a su tarifa (o escribe el motivo del cambio)';
    end if;
  end if;

  if tg_op = 'UPDATE' and (new.monto <> old.monto or new.medico_id is distinct from old.medico_id) then
    if exists (select 1 from cobros where cita_id = new.id and not anulado) then
      raise exception 'La cita ya fue cobrada; su monto o médico no se puede cambiar';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.monto <> old.monto then
    if coalesce(trim(new.motivo_ajuste_monto),'') = '' or new.motivo_ajuste_monto is not distinct from old.motivo_ajuste_monto then
      raise exception 'Para cambiar el monto escribe el motivo';
    end if;
  end if;
  if tg_op = 'INSERT' and new.monto <> v_tarifa and coalesce(trim(new.motivo_ajuste_monto),'') = '' then
    raise exception 'El monto es distinto a la tarifa del médico; escribe el motivo';
  end if;
  if tg_op = 'INSERT' and v_usuario and not coalesce(v_admin, false) then
    new.descuento_resuelto_por := null; new.descuento_resuelto_en := null;
  end if;
  -- Descuentos y cortesías: si no lo hace el administrador, quedan pendientes de autorización
  if v_cambia then
    if new.monto < v_tarifa and not coalesce(v_admin, false) and v_usuario then
      new.descuento_estado := 'pendiente'; new.descuento_resuelto_por := null; new.descuento_resuelto_en := null;
    elsif new.monto < v_tarifa then
      new.descuento_estado := 'aprobado'; new.descuento_resuelto_por := auth.uid(); new.descuento_resuelto_en := now();
    else
      new.descuento_estado := null;
    end if;
  end if;
  return new;
end $$;

------------------------------------------------------------------
-- 8. Bucket temporal de audios: deja de ser público
------------------------------------------------------------------
update storage.buckets set public = false where id = 'voces-tmp';
