// Pruebas del cliente de la CSI (Dual.pdf) contra un servidor FALSO: JWT, rutas, cuerpo, sobre de respuesta,
// lectura tolerante de campos, que nunca pase el teléfono y los modos de falla. No toca la BD.
// Uso: npm run probar:universidad
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import jwt from 'jsonwebtoken'

const SECRETO = 'secreto-de-prueba-csi'
let modo = 'ok'
const recibidas = []
const csi = http.createServer(async (req, res) => {
  let cuerpo = ''
  for await (const t of req) cuerpo += t
  recibidas.push({ url: req.url, metodo: req.method, auth: req.headers.authorization, cuerpo: JSON.parse(cuerpo || 'null') })
  const json = (status, c) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(c))
  const { matricula } = JSON.parse(cuerpo || '{}')
  if (modo === 'lento') return setTimeout(() => json(200, {}), 1500)
  if (modo === '500') return json(500, { success: false, code: 'ERROR', traceId: 't-500' })
  if (modo === '401') return json(401, { success: false, code: 'UNAUTHORIZED', traceId: 't-401' })
  if (modo === 'html') return res.writeHead(200, { 'content-type': 'text/html' }).end('<html>')
  if (matricula === 'NO-EXISTE') return json(404, { success: false, code: 'NOT_FOUND', message: 'Sin resultados', traceId: 't-404' })
  if (matricula === 'FALSE') return json(200, { success: false, code: 'NOT_FOUND', data: null, traceId: 't-f' })
  if (matricula === 'LISTA') {
    return json(200, { success: true, code: 'OK', traceId: 't-l', data: [
      { nombre: 'Otra Persona', matricula: 'LISTA-2' },
      { nombre: 'Persona Correcta', matricula: 'lista' },
    ] })
  }
  if (matricula === 'LISTA-SIN-MATCH') {
    return json(200, { success: true, code: 'OK', data: [{ nombre: 'A', matricula: 'X1' }, { nombre: 'B', matricula: 'X2' }] })
  }
  if (req.url.endsWith('/Docentes/Buscar')) {
    return json(200, { success: true, code: 'OK', data: { 'Nombre Completo': 'Docente de Prueba', 'División': 'TI' } })
  }
  json(200, {
    success: true, code: 'OK', message: 'Operación exitosa.', traceId: 't-ok',
    data: { Nombre: 'Ana Ramírez Soto', Matricula: matricula, Grupo: 'IDGS-81', 'División': 'Tecnologías de la Información',
      'Programa Educativo': 'Ingeniería en Desarrollo y Gestión de Software', telefono: '5551234567' },
  })
})
await new Promise((r) => csi.listen(0, '127.0.0.1', r))

// La configuración se lee al importar env.js: se fija antes de importar el cliente.
Object.assign(process.env, {
  API_URL_UNIVERSIDAD: `http://127.0.0.1:${csi.address().port}/api/EducacionDual/`,
  UNIVERSIDAD_JWT_SECRET: SECRETO, UNIVERSIDAD_JWT_ISSUER: 'uttec-dual', UNIVERSIDAD_JWT_AUDIENCE: 'csi-educacion-dual',
  UNIVERSIDAD_JWT_EXPIRA: '2m', TIMEOUT_UNIVERSIDAD_MS: '500',
})
// El resto de la configuración no se usa aquí, pero env.js la exige; las llaves del JWT propio se leen al importar.
if (!process.env.JWT_PRIVATE_KEY_PATH || !process.env.JWT_PUBLIC_KEY_PATH) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'probar-universidad-'))
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  fs.writeFileSync(path.join(dir, 'priv.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }))
  fs.writeFileSync(path.join(dir, 'pub.pem'), publicKey.export({ type: 'spki', format: 'pem' }))
  process.env.JWT_PRIVATE_KEY_PATH = path.join(dir, 'priv.pem')
  process.env.JWT_PUBLIC_KEY_PATH = path.join(dir, 'pub.pem')
}
for (const k of ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME', 'INTERNAL_TOKEN']) {
  process.env[k] ??= k === 'DB_PORT' ? '5432' : 'sin-usar'
}
const { consultarPersona } = await import('../src/funciones/universidad/clienteUniversidad.js')
const { hidratarPersona } = await import('../src/servicios/personas.js')
const { registrar } = await import('../src/servicios/auth.js')

let ok = 0, mal = 0
const check = (nombre, cond, extra = '') => {
  if (cond) { ok++; console.log(`  ✔ ${nombre}`) } else { mal++; console.log(`  ✘ ${nombre} ${extra}`) }
}
const status = async (fn) => { try { await fn(); return 'sin error' } catch (e) { return e.status ?? e.message } }

console.log('— petición a la CSI')
let p = await consultarPersona('ALUMNO', '20231001')
const ultima = recibidas.at(-1)
check('POST a /api/EducacionDual/Estudiantes/Buscar', ultima.metodo === 'POST' && ultima.url === '/api/EducacionDual/Estudiantes/Buscar', ultima.url)
check('cuerpo { nombre: null, matricula }', ultima.cuerpo?.nombre === null && ultima.cuerpo?.matricula === '20231001', JSON.stringify(ultima.cuerpo))
let claims = null
try {
  claims = jwt.verify(ultima.auth.replace(/^Bearer /, ''), SECRETO, { algorithms: ['HS256'], issuer: 'uttec-dual', audience: 'csi-educacion-dual' })
} catch (e) { claims = { error: e.message } }
check('JWT Bearer HS256 con emisor, audiencia y expiración', claims && !claims.error && claims.exp - claims.iat === 120, JSON.stringify(claims))

console.log('— lectura de la respuesta')
check('nombre completo, matrícula, grupo, división y programa', p?.nombre_completo === 'Ana Ramírez Soto' && p.matricula === '20231001' && p.grupo === 'IDGS-81' &&
  p.division === 'Tecnologías de la Información' && p.programa_educativo === 'Ingeniería en Desarrollo y Gestión de Software', JSON.stringify(p))
check('el teléfono nunca pasa aunque la CSI lo mande', p && !('telefono' in p) && !JSON.stringify(p).includes('5551234567'))
const antes = recibidas.length
await consultarPersona('ALUMNO', '20231001')
check('caché: la segunda consulta no llama a la CSI', recibidas.length === antes)
p = await consultarPersona('MENTOR_ACADEMICO', 'EMP-9')
check('docentes: POST /Docentes/Buscar y campos con espacios y acentos', recibidas.at(-1).url.endsWith('/Docentes/Buscar') && p?.nombre_completo === 'Docente de Prueba' && p.division === 'TI', JSON.stringify(p))
p = await consultarPersona('ALUMNO', 'LISTA')
check('data en lista: se toma la de la matrícula exacta', p?.nombre_completo === 'Persona Correcta', JSON.stringify(p))
check('lista sin coincidencia exacta → null', (await consultarPersona('ALUMNO', 'LISTA-SIN-MATCH')) === null)
check('404 → null (no encontrado)', (await consultarPersona('ALUMNO', 'NO-EXISTE')) === null)
check('success=false → null', (await consultarPersona('ALUMNO', 'FALSE')) === null)
check('tipo que no se consulta (MENTOR_UE) → null sin llamar', (await consultarPersona('MENTOR_UE', 'X')) === null)

console.log('— fallas de la CSI')
modo = '500'; check('500 → 503', (await status(() => consultarPersona('ALUMNO', 'A-500'))) === 503)
modo = '401'; check('401 (JWT mal configurado) → 503', (await status(() => consultarPersona('ALUMNO', 'A-401'))) === 503)
modo = 'html'; check('respuesta que no es JSON → 503', (await status(() => consultarPersona('ALUMNO', 'A-html'))) === 503)
modo = 'lento'; check('timeout → 503', (await status(() => consultarPersona('ALUMNO', 'A-lento'))) === 503)

console.log('— quién usa el cliente')
modo = '500'
const h = await hidratarPersona({ origen_datos: 'API', id_externo: 'A-caida', telefono: '5550000000' }, 'ALUMNO')
check('listados: con la CSI caída la persona sale sin nombre, sin romper', h.nombre === '(sin datos de la Universidad)' && h.telefono === '5550000000', JSON.stringify(h))
check('autorregistro con la CSI caída → 503 (no se registra sin validar)',
  (await status(() => registrar({ correo: 'a@x.com', password: 'Clave12345', matricula: 'A-caida2' }))) === 503)
modo = 'ok'
const h2 = await hidratarPersona({ origen_datos: 'API', id_externo: 'H-1', telefono: null }, 'ALUMNO')
check('hidratar: nombre completo de la CSI y teléfono solo el capturado en DUAL', h2.nombre === 'Ana Ramírez Soto' && h2.telefono === null, JSON.stringify(h2))
check('autorregistro con matrícula que la CSI no conoce → 400 (aunque mande nombre)',
  (await status(() => registrar({ correo: 'b@x.com', password: 'Clave12345', matricula: 'NO-EXISTE', nombre: 'X', apellido_paterno: 'Y' }))) === 400)

console.log(`\nRESULTADO: ${ok} ok, ${mal} fallos`)
csi.close()
process.exit(mal ? 1 : 0)
