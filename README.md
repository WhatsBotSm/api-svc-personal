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
| `npm run probar:universidad` | Cliente de la CSI contra un servidor falso (no usa la BD) |
| `DEMO_PASSWORD='…' npm run seed:2` | Paso 2 de los seeds: cuentas de demostración (requiere el paso 1 de academy con `--demo`; ver su README) |
| `npm run crear:enlace` | Crea la primera cuenta de Enlace en una base nueva (pide los datos; la contraseña no se muestra) |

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
| GET / PUT | `/auth/me` | JWT. `grado_academico` solo lo modifica el Mentor de UE; a ese rol se le exige teléfono de 10 dígitos y nombre y grado sin números |
| PUT | `/auth/me/password` | JWT |
| POST | `/auth/refresh` | JWT |
| GET / POST | `/enlace/usuarios` | JWT · rol `ENLACE_DUAL` · permiso `personas:administrar` |
| PUT | `/enlace/usuarios/:id` | Igual que la anterior |
| GET | `/enlace/mentores` | JWT · rol `ENLACE_DUAL`. Incluye `activo` (estado de la cuenta) |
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

## Servicios de la Universidad (CSI)

Integración según el documento de la CSI (Dual.pdf):

- `POST {API_URL_UNIVERSIDAD}/Estudiantes/Buscar` (alumnos) y `/Docentes/Buscar` (mentores académicos), con cuerpo
  `{ "nombre": null, "matricula": "<id>" }`. `API_URL_UNIVERSIDAD` incluye la ruta base `/api/EducacionDual`.
- JWT Bearer HS256 firmado en cada consulta con `UNIVERSIDAD_JWT_SECRET`, `UNIVERSIDAD_JWT_ISSUER`,
  `UNIVERSIDAD_JWT_AUDIENCE` y `UNIVERSIDAD_JWT_EXPIRA`, valores que acuerda la CSI. Si `API_URL_UNIVERSIDAD`
  está definida, el servicio no arranca sin esos tres valores.
- Se lee el sobre `{ success, code, message, data, traceId }`, con `data` como objeto o lista, y se toman solo
  nombre completo, matrícula, grupo, división y programa educativo. **El teléfono nunca se toma de la CSI**:
  el que se muestra siempre es el que la persona capturó en UTTEC-DUAL.
- Se guarda en caché 5 minutos por persona. No se guardan nombres de personas con origen `API`: se consultan
  en cada lectura, como pide la propuesta técnica.

Comportamiento ante fallas:

| Situación | Autorregistro (`/auth/registro`) | Alta por el Enlace | Listados y perfil |
|---|---|---|---|
| La CSI encuentra a la persona | Se crea con origen `API` | Se crea con origen `API` | Nombre de la CSI |
| La CSI no la conoce (404, `success:false`) | **400**: no hay autorregistro sin confirmación | El Enlace captura el nombre (origen `LOCAL`) | — |
| La CSI no responde (red, timeout, 5xx, 401) | **503** | **503** | Se muestra *(sin datos de la Universidad)* |
| Sin `API_URL_UNIVERSIDAD` (demo o piloto) | Directorio de demostración; si no está, se captura el nombre | Ídem | Ídem |

Pendiente de confirmar con la CSI: los nombres exactos de los campos, el catálogo de códigos y la llave de
búsqueda de docentes (por ahora `matricula`, la única del ejemplo del documento). Los nombres de campos se leen
sin distinguir mayúsculas, acentos ni separadores, y todo se ajusta en `leerPersona()` de `clienteUniversidad.js`.
