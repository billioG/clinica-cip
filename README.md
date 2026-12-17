# Centro Integral Pediátrico: app de control

App web (instalable en celular y computadora) para la agenda, los cobros, la farmacia y el cuadre de caja de la clínica.

## Qué controla

- **Agenda**: cada cita lleva la tarifa del médico (Q300 por defecto, distinta para especialistas). Cambiar el monto exige escribir el motivo.
- **Cobrar**: el total lo calcula la base de datos con los precios registrados. No hay ventas en Q0. Cada venta descuenta inventario.
- **Mi caja**: al final del día, la recepción cuenta el efectivo y lo escribe; el sistema compara contra lo esperado.
- **Administración**: cuadre por día y persona, anulación de cobros (con motivo y devolución de inventario), conciliación contra el reporte del banco, médicos y tarifas, usuarios.
- Los cobros no se pueden borrar ni editar. Todo cambio queda en una bitácora.

## Roles

| Rol | Puede |
|---|---|
| Recepción | Agendar, cobrar, ver farmacia, cerrar su caja |
| Doctora | Ver agenda, escribir notas de consulta, ver farmacia |
| Administrador | Todo, más cuadre, anulaciones, banco, tarifas y usuarios |

## Correr localmente

```bash
npm install
cp .env.example .env
npm run dev
```

## Base de datos

Supabase, proyecto `clinica-pediatrica`. Las migraciones aplicadas están registradas en el proyecto (tabla `supabase_migrations.schema_migrations`). `db/001_esquema_inicial.sql` es el borrador inicial del esquema.
