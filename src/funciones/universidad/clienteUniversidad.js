import jwt from 'jsonwebtoken'
import { env } from '../../configuraciones/env.js'
import { HttpError } from '../utilerias/httpError.js'

// Cliente de los servicios de Educación Dual de la CSI (documento "Dual.pdf", Depto. de Mantenimiento
// y Servicios). Lo que el documento fija:
//   - REST sobre HTTPS, JSON UTF-8, ruta base /api/EducacionDual (API_URL_UNIVERSIDAD la incluye).
//   - POST /Estudiantes/Buscar y POST /Docentes/Buscar con cuerpo { nombre, matricula }.
//   - Autenticación con JWT Bearer: emisor, audiencia, clave de firma (secreto) y expiración acordados
//     con la CSI. Lo firmamos aquí con HS256 en cada consulta; el secreto nunca va en el código.
//   - Respuesta de referencia { success, code, message, data, traceId }; data es un objeto o una lista.
//   - Campos: nombre completo, matrícula, grupo, división y programa educativo. NUNCA el teléfono.
// La estructura definitiva y los códigos de error "deberán acordarse durante la implementación": por eso
// la lectura de campos es tolerante (mayúsculas, acentos, guiones) y está concentrada en leerPersona().

const RUTA = { ALUMNO: '/Estudiantes/Buscar', MENTOR_ACADEMICO: '/Docentes/Buscar' }
const TTL_MS = 5 * 60 * 1000
const cache = new Map()

// Directorio de demostración (solo con USE_DEMO_UNIVERSIDAD=true y sin API_URL_UNIVERSIDAD), con la
// misma forma que devuelve la CSI: nombre completo en un solo campo y sin teléfono.
const DIRECTORIO_DEMO = {
  ALUMNO: {
    20231001: { nombre: 'Ana Ramírez Soto', grupo: 'IDGS-81', division: 'Tecnologías de la Información', programaEducativo: 'Ingeniería en Desarrollo y Gestión de Software' },
    20231002: { nombre: 'Luis Mendoza Cruz', grupo: 'IDGS-81', division: 'Tecnologías de la Información', programaEducativo: 'Ingeniería en Desarrollo y Gestión de Software' },
    20231003: { nombre: 'Paola Vargas Lima', grupo: 'IRIC-81', division: 'Tecnologías de la Información', programaEducativo: 'Ingeniería en Redes Inteligentes y Ciberseguridad' },
    20231004: { nombre: 'Jorge Torres Nava', grupo: 'IRIC-81', division: 'Tecnologías de la Información', programaEducativo: 'Ingeniería en Redes Inteligentes y Ciberseguridad' },
    20231005: { nombre: 'Daniela Ortiz Reyes', grupo: 'ITIID-71', division: 'Tecnologías de la Información', programaEducativo: 'Licenciatura en Ingeniería en Tecnologías de la Información e Innovación Digital' },
    20231006: { nombre: 'Carlos Peña Gómez', grupo: 'ITIID-71', division: 'Tecnologías de la Información', programaEducativo: 'Licenciatura en Ingeniería en Tecnologías de la Información e Innovación Digital' },
  },
  MENTOR_ACADEMICO: {
    'EMP-0001': { nombre: 'Lorena Ramírez Campoy', division: 'Tecnologías de la Información' },
    'EMP-0002': { nombre: 'Héctor Salgado Ibarra', division: 'Tecnologías de la Información' },
  },
}

export class UniversidadNoDisponible extends HttpError {
  constructor() {
    super(503, 'El servicio de la Universidad no está disponible, intenta de nuevo en unos momentos')
  }
}

// 'Programa Educativo', 'programa_educativo' y 'programaEducativo' → 'programaeducativo'
const normalizar = (k) => k.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase()

function leerPersona(obj, idExterno) {
  if (!obj || typeof obj !== 'object') return null
  const campos = Object.fromEntries(Object.entries(obj).map(([k, v]) => [normalizar(k), v]))
  const txt = (...claves) => {
    for (const c of claves) if (typeof campos[c] === 'string' && campos[c].trim()) return campos[c].trim()
    return null
  }
  const nombre_completo = txt('nombrecompleto', 'nombre')
  if (!nombre_completo) return null
  // Solo lo autorizado por la CSI; aunque llegara un teléfono, aquí se descarta.
  return {
    nombre_completo,
    matricula: txt('matricula', 'identificador') ?? String(idExterno),
    grupo: txt('grupo'),
    division: txt('division'),
    programa_educativo: txt('programaeducativo', 'programa'),
  }
}

// data puede ser un objeto o una lista. En una lista se toma la persona con esa matrícula exacta;
// si no viene la matrícula y hay un solo resultado, ese.
function elegir(data, idExterno) {
  const lista = Array.isArray(data) ? data : data ? [data] : []
  const personas = lista.map((o) => leerPersona(o, idExterno)).filter(Boolean)
  const id = String(idExterno).trim().toLowerCase()
  const exacta = personas.find((p) => p.matricula.toLowerCase() === id)
  if (exacta) return exacta
  return personas.length === 1 && lista.length === 1 ? personas[0] : null
}

function firmarTokenCsi() {
  return jwt.sign({}, env.UNIVERSIDAD_JWT_SECRET, {
    algorithm: 'HS256',
    issuer: env.UNIVERSIDAD_JWT_ISSUER,
    audience: env.UNIVERSIDAD_JWT_AUDIENCE,
    expiresIn: env.UNIVERSIDAD_JWT_EXPIRA,
  })
}

async function consultarCsi(tipo, idExterno) {
  let res
  try {
    res = await fetch(env.API_URL_UNIVERSIDAD + RUTA[tipo], {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${firmarTokenCsi()}` },
      body: JSON.stringify({ nombre: null, matricula: String(idExterno) }),
      signal: AbortSignal.timeout(env.TIMEOUT_UNIVERSIDAD_MS),
    })
  } catch (e) {
    console.error(`[clienteUniversidad] ${RUTA[tipo]}:`, e.name === 'TimeoutError' ? 'timeout' : e.message)
    throw new UniversidadNoDisponible()
  }

  let cuerpo = null
  try { cuerpo = await res.json() } catch { /* sin cuerpo JSON */ }
  const traceId = cuerpo?.traceId ?? '-'

  if (res.status === 404) return null
  if (!res.ok || !cuerpo || typeof cuerpo !== 'object') {
    // 401/403 casi siempre es configuración del JWT (secreto, emisor o audiencia distintos a los acordados)
    console.error(`[clienteUniversidad] ${RUTA[tipo]} respondió ${res.status} (traceId ${traceId})`)
    throw new UniversidadNoDisponible()
  }
  if (cuerpo.success === false) {
    // Sin catálogo de códigos acordado todavía: un success=false se trata como "no encontrado"
    console.warn(`[clienteUniversidad] ${RUTA[tipo]} success=false code=${cuerpo.code ?? '-'} (traceId ${traceId})`)
    return null
  }
  return elegir('data' in cuerpo ? cuerpo.data : cuerpo, idExterno)
}

// true cuando se consulta la CSI real (no el directorio de demostración)
export const universidadConectada = () => Boolean(env.API_URL_UNIVERSIDAD)

// Devuelve { nombre_completo, matricula, grupo, division, programa_educativo } o null si la Universidad no
// conoce a esa persona. Lanza UniversidadNoDisponible (503) si el servicio está configurado y no responde
// bien: quien llama decide si eso detiene la operación (alta) o solo degrada el nombre (listados).
export async function consultarPersona(tipo, idExterno) {
  if (!RUTA[tipo] || !idExterno) return null

  const clave = `${tipo}:${idExterno}`
  const hit = cache.get(clave)
  if (hit && Date.now() - hit.t < TTL_MS) return hit.v

  let valor = null
  if (universidadConectada()) valor = await consultarCsi(tipo, idExterno)
  else if (env.USE_DEMO_UNIVERSIDAD) valor = elegir(DIRECTORIO_DEMO[tipo]?.[idExterno] ?? null, idExterno)

  if (valor) cache.set(clave, { t: Date.now(), v: valor })
  return valor
}
