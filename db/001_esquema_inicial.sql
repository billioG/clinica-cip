-- Clínica pediátrica: esquema inicial (borrador, paso 1 del plan)
-- Objetivo: que cada quetzal cobrado nazca de una cita atendida o de una venta de farmacia,
-- quede a nombre de quien lo cobró, y cuadre contra el corte de caja y el reporte del banco (POS).

create extension if not exists pgcrypto;

-- Usuarios y roles ----------------------------------------------------------
create type rol_usuario as enum ('doctora', 'recepcion', 'administrador');

create table perfiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nombre text not null,
  rol rol_usuario not null,
  activo boolean not null default true,
  creado_en timestamptz not null default now()
);

-- Médicos y especialistas (la doctora de planta y los que llegan de visita)
create table medicos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  especialidad text not null default 'Pediatría',
  tarifa_consulta numeric(10,2) not null default 300.00 check (tarifa_consulta >= 0),
  es_externo boolean not null default false,
  activo boolean not null default true
);

-- Pacientes -----------------------------------------------------------------
create table pacientes (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  fecha_nacimiento date,
  sexo text check (sexo in ('F','M')),
  encargado_nombre text,
  encargado_telefono text,          -- WhatsApp del papá/mamá
  notas text,
  creado_en timestamptz not null default now()
);

-- Citas ---------------------------------------------------------------------
create type estado_cita as enum ('agendada','confirmada','atendida','cancelada','no_asistio');

create table citas (
  id uuid primary key default gen_random_uuid(),
  paciente_id uuid not null references pacientes(id),
  medico_id uuid not null references medicos(id),
  inicia_en timestamptz not null,
  motivo text,
  estado estado_cita not null default 'agendada',
  -- monto fijado al agendar según la tarifa del médico; cambiarlo requiere motivo
  monto numeric(10,2) not null check (monto >= 0),
  motivo_ajuste_monto text,
  confirmada_por_whatsapp boolean not null default false,
  creado_por uuid references perfiles(id),
  creado_en timestamptz not null default now()
);

-- Notas de la consulta (las escribe la doctora al atender)
create table consultas (
  id uuid primary key default gen_random_uuid(),
  cita_id uuid not null unique references citas(id),
  peso_kg numeric(5,2),
  talla_cm numeric(5,1),
  diagnostico text,
  indicaciones text,
  proximo_control date,
  creado_por uuid references perfiles(id),
  creado_en timestamptz not null default now()
);

-- Farmacia ------------------------------------------------------------------
create table productos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  categoria text,
  costo numeric(10,2) check (costo >= 0),
  precio numeric(10,2) not null check (precio > 0),   -- nunca precio en cero
  stock_minimo integer not null default 0,
  activo boolean not null default true
);

-- Lotes para controlar vencimientos
create table lotes (
  id uuid primary key default gen_random_uuid(),
  producto_id uuid not null references productos(id),
  cantidad integer not null check (cantidad >= 0),
  vence_en date,
  ingresado_en timestamptz not null default now()
);

-- Todo movimiento de inventario queda registrado (entradas, ventas, ajustes)
create type tipo_movimiento as enum ('entrada','venta','ajuste','vencido');

create table movimientos_inventario (
  id uuid primary key default gen_random_uuid(),
  producto_id uuid not null references productos(id),
  lote_id uuid references lotes(id),
  tipo tipo_movimiento not null,
  cantidad integer not null,          -- positiva entra, negativa sale
  motivo text,
  hecho_por uuid references perfiles(id),
  hecho_en timestamptz not null default now()
);

-- Cobros y caja -------------------------------------------------------------
create type metodo_pago as enum ('efectivo','pos');

create table cortes_caja (
  id uuid primary key default gen_random_uuid(),
  fecha date not null,
  responsable uuid not null references perfiles(id),
  efectivo_contado numeric(10,2),
  cerrado_en timestamptz,
  revisado_por uuid references perfiles(id),
  observaciones text,
  unique (fecha, responsable)
);

create table cobros (
  id uuid primary key default gen_random_uuid(),
  cita_id uuid references citas(id),
  metodo metodo_pago not null,
  total numeric(10,2) not null check (total > 0),
  referencia_pos text,               -- número de autorización del voucher
  corte_id uuid references cortes_caja(id),
  cobrado_por uuid not null references perfiles(id),
  cobrado_en timestamptz not null default now(),
  anulado boolean not null default false,
  anulado_motivo text,
  anulado_por uuid references perfiles(id)
);

create table cobro_detalle (
  id uuid primary key default gen_random_uuid(),
  cobro_id uuid not null references cobros(id) on delete cascade,
  producto_id uuid references productos(id),   -- null = línea de consulta
  descripcion text not null,
  cantidad integer not null default 1 check (cantidad > 0),
  precio_unitario numeric(10,2) not null check (precio_unitario > 0),
  subtotal numeric(10,2) generated always as (cantidad * precio_unitario) stored
);

-- Reporte del banco (POS) importado para conciliar
create table transacciones_banco (
  id uuid primary key default gen_random_uuid(),
  fecha timestamptz not null,
  monto numeric(10,2) not null,
  autorizacion text,
  ultimos_digitos text,
  cobro_id uuid references cobros(id),   -- se llena al conciliar
  importado_en timestamptz not null default now()
);

-- Bitácora: quién cambió o anuló qué
create table bitacora (
  id bigserial primary key,
  tabla text not null,
  registro_id uuid,
  accion text not null,
  antes jsonb,
  despues jsonb,
  hecho_por uuid,
  hecho_en timestamptz not null default now()
);

-- Vista: cuadre diario esperado vs contado vs banco
create view cuadre_diario as
select
  cc.id as corte_id,
  cc.fecha,
  cc.responsable,
  coalesce(sum(c.total) filter (where c.metodo = 'efectivo' and not c.anulado), 0) as efectivo_esperado,
  cc.efectivo_contado,
  cc.efectivo_contado - coalesce(sum(c.total) filter (where c.metodo = 'efectivo' and not c.anulado), 0) as diferencia_efectivo,
  coalesce(sum(c.total) filter (where c.metodo = 'pos' and not c.anulado), 0) as pos_registrado,
  (select coalesce(sum(tb.monto), 0) from transacciones_banco tb where tb.fecha::date = cc.fecha) as pos_banco
from cortes_caja cc
left join cobros c on c.corte_id = cc.id
group by cc.id;

-- Pendiente: políticas RLS por rol, triggers de bitácora y de descuento de inventario.
