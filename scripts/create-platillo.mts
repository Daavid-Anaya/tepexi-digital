/**
 * Script: create-platillo.mts
 * Crea un platillo (gastronomia) en Sanity como BORRADOR a partir de un JSON. Nunca publica: se publica desde el Studio.
 * La lógica vive en src/lib/platillo-cli.ts; este archivo solo conecta el entorno real (clientes de Sanity,
 * archivos, consola) y sale con el código que devuelve.
 *
 * Uso:
 *   node scripts/create-platillo.mts <platillo.json> [--dry-run]
 *   node scripts/create-platillo.mts --list-categorias
 *
 * Requiere en .env.local: NEXT_PUBLIC_SANITY_PROJECT_ID, NEXT_PUBLIC_SANITY_DATASET y SANITY_API_READ_TOKEN.
 * Una creación real exige además SANITY_API_WRITE_TOKEN (token con rol Editor, distinto del de lectura).
 *
 * Códigos de salida: 0 = listo; 1 = el platillo no pasa la validación, está duplicado o la categoría no existe o es ambigua;
 * 2 = uso incorrecto, configuración faltante o error de Sanity.
 */

import { createClient } from '@sanity/client'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Node ejecuta TypeScript de forma nativa, pero exige extensiones en los imports relativos.
// Los módulos de src/lib las omiten (convención de Next), así que se completan con ".ts".
// Además se declaran como ESM: package.json no tiene "type": "module" y Node avisaría al reinterpretarlos.
registerHooks({
  resolve(specifier, context, nextResolve) {
    let result
    try {
      result = nextResolve(specifier, context)
    } catch (error) {
      if (!specifier.startsWith('.') || path.extname(specifier)) throw error
      result = nextResolve(`${specifier}.ts`, context)
    }
    return result.url.endsWith('.ts') && !result.url.includes('/node_modules/')
      ? { ...result, format: 'module-typescript' }
      : result
  },
})

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const envPath = path.join(ROOT, '.env.local')
if (existsSync(envPath)) process.loadEnvFile(envPath)

const cliModule = new URL('../src/lib/platillo-cli.ts', import.meta.url).href
const { runPlatilloCli }: typeof import('../src/lib/platillo-cli') = await import(cliModule)
const imageModule = new URL('../src/lib/draft-image.ts', import.meta.url).href
const { convertToWebp }: typeof import('../src/lib/draft-image') = await import(imageModule)

const API_VERSION = '2025-03-01'

const code = await runPlatilloCli(process.argv.slice(2), {
  env: process.env,
  stdout: (line) => console.log(line),
  stderr: (line) => console.error(line),
  readClient: (config) => createClient({ ...config, apiVersion: API_VERSION, useCdn: false }),
  writeClient: (config) => createClient({ ...config, apiVersion: API_VERSION, useCdn: false }),
  fileExists: (file) => existsSync(file),
  readFile: (file) => readFileSync(file, 'utf-8'),
  readBytes: (file) => readFileSync(file),
  convertImage: convertToWebp,
})

// Con salida a un pipe, process.exit podría cortar lo que todavía no se escribió: se espera a que se vacíe.
await Promise.all([process.stdout, process.stderr].map((stream) => new Promise<void>((resolve) => stream.write('', () => resolve()))))
process.exit(code)
