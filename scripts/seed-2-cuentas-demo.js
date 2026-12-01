// Seed, paso 2 de 3 (personal): cuentas de demostración. Requiere el paso 1 de academy con --demo
// (lee de seed-map.json las unidades económicas). Idempotente: una cuenta que ya existe se reutiliza.
//   - Dos Mentores de UE (uno por empresa de demo), un Mentor Académico y tres alumnos.
//   - Alumnos y Mentor Académico usan matrículas/claves del directorio de demostración de la Universidad; si la
//     Universidad no las conoce, se capturan con el nombre de aquí (origen LOCAL).
// La contraseña de TODAS las cuentas de demo sale de DEMO_PASSWORD (mínimo 8 caracteres); no está en el código.
// Uso: DEMO_PASSWORD='…' npm run seed:2
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { crearUsuario } from '../src/servicios/usuarios.js'
import { db, pool } from '../src/configuraciones/baseDatos.js'

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const RUTA_MAPA = path.resolve(process.env.SEED_MAP ?? path.join(RAIZ, '..', 'seed-map.json'))

if (process.env.NODE_ENV === 'production') {
  console.error('Los datos de demostración no se cargan con NODE_ENV=production.')
  process.exit(1)
}
const PASSWORD = process.env.DEMO_PASSWORD
if (!PASSWORD || PASSWORD.length < 8) {
  console.error('Define DEMO_PASSWORD (mínimo 8 caracteres): es la contraseña de todas las cuentas de demostración.')
  process.exit(1)
}
const mapa = fs.existsSync(RUTA_MAPA) ? JSON.parse(fs.readFileSync(RUTA_MAPA, 'utf8')) : {}
const empresas = mapa.paso1?.empresas ?? {}
if (!empresas.demo1 || !empresas.demo2) {
  console.error(`Falta el paso 1 con --demo (no hay empresas de demostración en ${RUTA_MAPA}).`)
  process.exit(1)
}

const CUENTAS = [
  { clave: 'mentor_ue1', rol: 'MENTOR_UE', correo: 'mentor.ue1.demo@uttec.test', nombre: 'Mónica', apellido_paterno: 'Herrera', apellido_materno: 'Lugo', puesto: 'Líder de desarrollo', id_empresa: empresas.demo1 },
  { clave: 'mentor_ue2', rol: 'MENTOR_UE', correo: 'mentor.ue2.demo@uttec.test', nombre: 'Ricardo', apellido_paterno: 'Salas', apellido_materno: 'Nieto', puesto: 'Jefe de infraestructura', id_empresa: empresas.demo2 },
  { clave: 'mentor_academico', rol: 'MENTOR_ACADEMICO', correo: 'mentor.academico.demo@uttec.test', id_externo: 'EMP-0002', nombre: 'Héctor', apellido_paterno: 'Salgado', apellido_materno: 'Ibarra', grado_academico: 'Maestría' },
  { clave: 'alumno1', rol: 'ALUMNO', correo: 'alumno1.demo@uttec.test', matricula: '20231005', nombre: 'Daniela', apellido_paterno: 'Ortiz', apellido_materno: 'Reyes', programa: 'IDGS', cuatrimestre: 7 },
  { clave: 'alumno2', rol: 'ALUMNO', correo: 'alumno2.demo@uttec.test', matricula: '20231006', nombre: 'Carlos', apellido_paterno: 'Peña', apellido_materno: 'Gómez', programa: 'IDGS', cuatrimestre: 7 },
  { clave: 'alumno3', rol: 'ALUMNO', correo: 'alumno3.demo@uttec.test', matricula: '20231002', nombre: 'Luis', apellido_paterno: 'Mendoza', apellido_materno: 'Cruz', programa: 'ITIID-R', cuatrimestre: 7 },
]

const existente = (correo) =>
  db.one(
    `SELECT cu.id_cat_user, cu.id_persona, cu.cat_roles #>> '{}' AS rol, p.id_externo, pd.id_personal_dual
       FROM cat_user cu JOIN persona p ON p.id_persona = cu.id_persona
       LEFT JOIN personal_dual pd ON pd.id_persona = cu.id_persona
      WHERE lower(cu.usuario) = lower($1)`,
    [correo],
  )

try {
  const resultado = {}
  let nuevas = 0
  for (const c of CUENTAS) {
    let fila = await existente(c.correo)
    if (fila && fila.rol !== c.rol) throw new Error(`${c.correo} ya existe con otro rol (${fila.rol})`)
    if (!fila) {
      const { clave: _c, programa: _p, cuatrimestre: _q, ...alta } = c
      await crearUsuario({ ...alta, password: PASSWORD })
      fila = await existente(c.correo)
      nuevas++
    }
    resultado[c.clave] = {
      id_cat_user: fila.id_cat_user, id_persona: fila.id_persona, id_personal_dual: fila.id_personal_dual ?? null, correo: c.correo,
      ...(c.rol === 'ALUMNO' ? { matricula: fila.id_externo, programa: c.programa, cuatrimestre: c.cuatrimestre } : {}),
      ...(c.rol === 'MENTOR_UE' ? { id_empresa: c.id_empresa } : {}),
    }
  }
  const nuevoMapa = { ...mapa, paso2: resultado, actualizado: new Date().toISOString() }
  fs.writeFileSync(RUTA_MAPA, JSON.stringify(nuevoMapa, null, 2) + '\n', { mode: 0o600 })
  console.log(`Paso 2 listo: ${nuevas} cuenta(s) nueva(s), ${CUENTAS.length - nuevas} ya existían.`)
  for (const c of CUENTAS) console.log(`  ${c.rol.padEnd(17)} ${c.correo}`)
  console.log(`Ids guardados en ${RUTA_MAPA}. Sigue el paso 3 en academy.`)
} catch (e) {
  console.error('No se completó el paso 2:', e.message)
  process.exitCode = 1
} finally {
  await pool.end()
}
