// Crea la primera cuenta de Enlace de Educación Dual en una base nueva (el registro público solo crea
// alumnos, así que sin esta cuenta nadie puede administrar). Pide los datos en la terminal; la contraseña
// no se muestra ni queda en el historial de la shell. Usa la misma validación y los mismos perfiles que
// POST /enlace/usuarios. Toma la BD del .env.
// Uso: npm run crear:enlace
import readline from 'node:readline'
import { crearUsuario } from '../src/servicios/usuarios.js'
import { pool } from '../src/configuraciones/baseDatos.js'

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY })
let oculto = false
// Con la entrada oculta solo se escribe el texto de la pregunta, no lo que se teclea
const escribirOriginal = rl._writeToOutput?.bind(rl)
rl._writeToOutput = (texto) => {
  if (!oculto || !escribirOriginal) return escribirOriginal?.(texto)
  if (texto.includes('\n')) escribirOriginal('\n')
}
// El iterador guarda en cola las líneas que llegan antes de preguntar (rl.question las perdería si la
// entrada viene de un archivo o de una tubería).
const lineas = rl[Symbol.asyncIterator]()
async function preguntar(texto, { ocultar = false } = {}) {
  oculto = false
  process.stdout.write(texto)
  oculto = ocultar
  const { value, done } = await lineas.next()
  oculto = false
  if (!process.stdin.isTTY) process.stdout.write('\n')
  if (done) throw new Error('Faltan datos: se terminó la entrada')
  return value.trim()
}

try {
  console.log(`Nueva cuenta de Enlace de Educación Dual en ${process.env.DB_NAME ?? '(DB_NAME del .env)'} @ ${process.env.DB_HOST ?? '?'}\n`)
  const correo = await preguntar('Correo (será el usuario): ')
  const nombre = await preguntar('Nombre(s): ')
  const apellido_paterno = await preguntar('Apellido paterno: ')
  const apellido_materno = await preguntar('Apellido materno (opcional): ')
  const puesto = await preguntar('Puesto (opcional): ')
  const password = await preguntar('Contraseña (mínimo 8 caracteres): ', { ocultar: true })
  const confirmacion = await preguntar('Repite la contraseña: ', { ocultar: true })
  if (password !== confirmacion) throw Object.assign(new Error('Las contraseñas no coinciden'), { status: 400 })

  const creada = await crearUsuario({
    rol: 'ENLACE_DUAL', correo, password, nombre, apellido_paterno,
    apellido_materno: apellido_materno || undefined, puesto: puesto || undefined,
  })
  console.log(`\nCuenta creada (id_cat_user ${creada.id_cat_user}). Ya puedes entrar con ${correo.toLowerCase()}.`)
  process.exitCode = 0
} catch (e) {
  console.error(`\nNo se creó la cuenta: ${e.status ? e.message : e.message ?? e}`)
  process.exitCode = 1
} finally {
  rl.close()
  await pool.end()
}
