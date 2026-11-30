# api-svc-personal

Servicio de **información personal** de UTTEC-DUAL: personas, cuentas, autenticación y personal dual
(Enlace dual, mentores UE y mentores académicos). Emite los JWT que usan `api-svc-academy` y `api-svc-docs`.

Node.js 20+ · Express 5 · PostgreSQL · JWT RS256

## Puesta en marcha

```bash
npm install
cp .env.example .env          # y llena las variables marcadas con (*)
mkdir -p keys
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out keys/jwt-private.pem
openssl rsa -in keys/jwt-private.pem -pubout -out keys/jwt-public.pem
npm run dev
```

El servicio escucha en `PORT` (4001 por defecto) bajo el prefijo `BASE_API` (`/api`).

| Script | Uso |
|---|---|
| `npm run dev` | Arranque con recarga automática |
| `npm start` | Arranque en producción |
| `npm run probar:dao` | Prueba rápida de la capa de datos contra la BD configurada |

Los demás scripts de `scripts/probar-*.js` se ejecutan con `node scripts/<archivo>.js`.

## Estructura

```
app.js                  Arranque de Express, idTrackingReq, log con datos sensibles ocultos
src/
  configuraciones/      env, pool de PostgreSQL, llaves JWT, perfiles (módulos y permisos por rol)
  rutas/                Definición de rutas
  controladores/        Capa HTTP
  servicios/            Reglas de negocio
  dao/                  Consultas SQL
  middlewares/          verificaToken, permisos, x-internal-token, limitadores, errores
  funciones/            Seguridad (tokens), cliente de la Universidad, validaciones y utilerías
scripts/                Pruebas manuales contra la BD
```

## Rutas

| Método | Ruta | Acceso |
|---|---|---|
| GET | `/health` | Público (fuera de `BASE_API`) |
| POST | `/auth/login`, `/auth/registro` | Público, con límite de intentos |
| GET / PUT | `/auth/me` | JWT |
| PUT | `/auth/me/password` | JWT |
| POST | `/auth/refresh` | JWT |
| GET / POST | `/enlace/usuarios` | JWT · rol `ENLACE_DUAL` · permiso `personas:administrar` |
| PUT | `/enlace/usuarios/:id` | Igual que la anterior |
| GET | `/enlace/mentores` | JWT · rol `ENLACE_DUAL` |
| POST | `/internal/personas/resolver` | `x-internal-token` |
| GET | `/internal/personal-dual`, `/internal/personal-dual/:id` | `x-internal-token` |
| GET | `/internal/cuentas/:id` | `x-internal-token`. `{ id_cat_user, activo, rol, permisos }`; academy y docs lo usan para rechazar cuentas desactivadas |

## Contrato con los otros servicios

- **JWT**: RS256, `iss=api-svc-personal`, `aud=uttec-dual`, vigencia `JWT_EXPIRES` (1 h). Los otros servicios
  lo verifican solo con la **llave pública**.
- **Permisos**: se definen en `src/configuraciones/perfiles.js` y viajan en el token. academy y docs los exigen
  por nombre, así que renombrar o quitar uno rompe a esos servicios.
- **`/internal/*`**: solo entre servicios, con el encabezado `x-internal-token` (nunca el JWT de un usuario).
- **`idTrackingReq`**: se reutiliza el encabezado entrante o se genera uno, y se devuelve en la respuesta.
