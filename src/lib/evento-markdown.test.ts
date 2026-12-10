import { describe, expect, it } from 'vitest'
import { markdownToPortableText } from './evento-markdown'

function keys() {
  let next = 0
  return () => `k${++next}`
}

function convert(text: string) {
  const result = markdownToPortableText(text, keys())
  if (!result.ok) throw new Error(`expected ok, got ${result.errors.join(' | ')}`)
  return result.blocks
}

function errorsOf(text: string) {
  const result = markdownToPortableText(text, keys())
  if (result.ok) throw new Error('expected errors')
  return result.errors
}

function span(key: string, text: string, marks: string[] = []) {
  return { _type: 'span', _key: key, text, marks }
}

function block(key: string, style: string, children: ReturnType<typeof span>[], extra: Record<string, unknown> = {}) {
  return { _type: 'block', _key: key, style, markDefs: [], children, ...extra }
}

describe('texto sin sintaxis (S27)', () => {
  const fixtures: { text: string; expected: ReturnType<typeof block>[] }[] = [
    {
      text: 'Primera línea\nsigue.\n\n  Segundo párrafo  ',
      expected: [
        block('k1', 'normal', [span('k2', 'Primera línea sigue.')]),
        block('k3', 'normal', [span('k4', 'Segundo párrafo')]),
      ],
    },
    { text: 'Un solo párrafo.', expected: [block('k1', 'normal', [span('k2', 'Un solo párrafo.')])] },
    {
      text: 'Uno\n\n\n\nDos\n   \nTres',
      expected: [
        block('k1', 'normal', [span('k2', 'Uno')]),
        block('k3', 'normal', [span('k4', 'Dos')]),
        block('k5', 'normal', [span('k6', 'Tres')]),
      ],
    },
    {
      text: 'Con\r\nsalto de línea\r\n\r\nWindows',
      expected: [
        block('k1', 'normal', [span('k2', 'Con salto de línea')]),
        block('k3', 'normal', [span('k4', 'Windows')]),
      ],
    },
    {
      text: '#hashtag y a - b, 100% seguro, 5 > 3, $50 | gratis. ¡Ven!',
      expected: [block('k1', 'normal', [span('k2', '#hashtag y a - b, 100% seguro, 5 > 3, $50 | gratis. ¡Ven!')])],
    },
    {
      text: 'Dos  espacios\tinternos se conservan',
      expected: [block('k1', 'normal', [span('k2', 'Dos  espacios\tinternos se conservan')])],
    },
    { text: '  \n\n  Empieza tarde  \n\n  ', expected: [block('k1', 'normal', [span('k2', 'Empieza tarde')])] },
    {
      text: 'Ruta C:\\carpeta\\archivo y 2 + 2 = 4 (con paréntesis).',
      expected: [block('k1', 'normal', [span('k2', 'Ruta C:\\carpeta\\archivo y 2 + 2 = 4 (con paréntesis).')])],
    },
  ]

  for (const { text, expected } of fixtures) {
    it(`produce los bloques esperados: ${JSON.stringify(text)}`, () => {
      expect(convert(text)).toEqual(expected)
    })
  }

  it('el texto vacío no produce bloques', () => {
    expect(convert('')).toEqual([])
    expect(convert('  \n \n')).toEqual([])
  })
})

describe('prefijos de línea (S27)', () => {
  it('"## " es h2, "### " es h3 y "#### " es h4', () => {
    expect(convert('## Título\n\n### Subtítulo\n\n#### Menor')).toEqual([
      block('k1', 'h2', [span('k2', 'Título')]),
      block('k3', 'h3', [span('k4', 'Subtítulo')]),
      block('k5', 'h4', [span('k6', 'Menor')]),
    ])
  })

  it('"> " es blockquote y "!!! " es notice', () => {
    expect(convert('> Una cita\n\n!!! Llegá temprano')).toEqual([
      block('k1', 'blockquote', [span('k2', 'Una cita')]),
      block('k3', 'notice', [span('k4', 'Llegá temprano')]),
    ])
  })

  it('"- " es un ítem con viñetas de nivel 1', () => {
    expect(convert('- Pan')).toEqual([block('k1', 'normal', [span('k2', 'Pan')], { listItem: 'bullet', level: 1 })])
  })

  it('"N. " es un ítem numerado de nivel 1, sea cual sea el número', () => {
    expect(convert('1. Uno\n7. Dos')).toEqual([
      block('k1', 'normal', [span('k2', 'Uno')], { listItem: 'number', level: 1 }),
      block('k3', 'normal', [span('k4', 'Dos')], { listItem: 'number', level: 1 }),
    ])
  })

  it('cada línea de lista consecutiva es un ítem aparte', () => {
    expect(convert('- Uno\n- Dos\n- Tres')).toEqual([
      block('k1', 'normal', [span('k2', 'Uno')], { listItem: 'bullet', level: 1 }),
      block('k3', 'normal', [span('k4', 'Dos')], { listItem: 'bullet', level: 1 }),
      block('k5', 'normal', [span('k6', 'Tres')], { listItem: 'bullet', level: 1 }),
    ])
  })

  it('un prefijo sin el espacio que lo sigue es texto normal', () => {
    expect(convert('##sinespacio\n\n-sin espacio\n\n1.5 litros\n\n>no es cita\n\n!!!no es aviso')).toEqual([
      block('k1', 'normal', [span('k2', '##sinespacio')]),
      block('k3', 'normal', [span('k4', '-sin espacio')]),
      block('k5', 'normal', [span('k6', '1.5 litros')]),
      block('k7', 'normal', [span('k8', '>no es cita')]),
      block('k9', 'normal', [span('k10', '!!!no es aviso')]),
    ])
  })

  it('una línea con prefijo dentro de un párrafo empieza un bloque nuevo', () => {
    expect(convert('Introducción\n## Título\nDespués\n- Ítem')).toEqual([
      block('k1', 'normal', [span('k2', 'Introducción')]),
      block('k3', 'h2', [span('k4', 'Título')]),
      block('k5', 'normal', [span('k6', 'Después')]),
      block('k7', 'normal', [span('k8', 'Ítem')], { listItem: 'bullet', level: 1 }),
    ])
  })

  it('una línea normal después de una cita, un aviso o un ítem continúa ese bloque con un espacio', () => {
    expect(convert('> Primera\ncontinúa\n\n!!! Aviso\nsigue\n\n- Ítem\nlargo')).toEqual([
      block('k1', 'blockquote', [span('k2', 'Primera continúa')]),
      block('k3', 'notice', [span('k4', 'Aviso sigue')]),
      block('k5', 'normal', [span('k6', 'Ítem largo')], { listItem: 'bullet', level: 1 }),
    ])
  })

  it('un párrafo de varias líneas une los saltos simples y la línea en blanco corta el bloque', () => {
    expect(convert('Uno\ndos\n\nTres')).toEqual([
      block('k1', 'normal', [span('k2', 'Uno dos')]),
      block('k3', 'normal', [span('k4', 'Tres')]),
    ])
  })
})

describe('marcas en línea (S27)', () => {
  it('**x** es strong', () => {
    expect(convert('Hola **mundo** feliz')).toEqual([
      block('k1', 'normal', [span('k2', 'Hola '), span('k3', 'mundo', ['strong']), span('k4', ' feliz')]),
    ])
  })

  it('*x* es em', () => {
    expect(convert('Hola *mundo*')).toEqual([block('k1', 'normal', [span('k2', 'Hola '), span('k3', 'mundo', ['em'])])])
  })

  it('==x== es highlight', () => {
    expect(convert('==Gratis== para todos')).toEqual([
      block('k1', 'normal', [span('k2', 'Gratis', ['highlight']), span('k3', ' para todos')]),
    ])
  })

  it('las marcas se combinan y se anidan', () => {
    expect(convert('***Ojo*** y **a *b* c**')).toEqual([
      block('k1', 'normal', [
        span('k2', 'Ojo', ['strong', 'em']),
        span('k3', ' y '),
        span('k4', 'a ', ['strong']),
        span('k5', 'b', ['strong', 'em']),
        span('k6', ' c', ['strong']),
      ]),
    ])
  })

  it('una marca puede abarcar el salto de línea de un párrafo', () => {
    expect(convert('**uno\ndos**')).toEqual([block('k1', 'normal', [span('k2', 'uno dos', ['strong'])])])
  })

  it('las marcas funcionan dentro de títulos, citas y listas', () => {
    expect(convert('## Gran **fiesta**\n\n- *Pan*')).toEqual([
      block('k1', 'h2', [span('k2', 'Gran '), span('k3', 'fiesta', ['strong'])]),
      block('k4', 'normal', [span('k5', 'Pan', ['em'])], { listItem: 'bullet', level: 1 }),
    ])
  })

  it('una marca vacía no deja ningún span', () => {
    expect(convert('a****b')).toEqual([block('k1', 'normal', [span('k2', 'a'), span('k3', 'b')])])
  })
})

describe('escapes (S27)', () => {
  it('\\*, \\=, \\[, \\] y \\\\ producen el carácter literal', () => {
    expect(convert('2 \\* 3 \\=\\= \\[a\\] \\\\')).toEqual([block('k1', 'normal', [span('k2', '2 * 3 == [a] \\')])])
  })

  it('un carácter escapado no abre una marca', () => {
    expect(convert('\\*no\\* y **sí**')).toEqual([
      block('k1', 'normal', [span('k2', '*no* y '), span('k3', 'sí', ['strong'])]),
    ])
  })

  it('\\` produce una comilla invertida literal, en cualquier posición (S4)', () => {
    expect(convert('Usá \\`código\\` acá')).toEqual([block('k1', 'normal', [span('k2', 'Usá `código` acá')])])
    expect(convert('\\`inicio')).toEqual([block('k1', 'normal', [span('k2', '`inicio')])])
    expect(convert('**a \\` b**')).toEqual([block('k1', 'normal', [span('k2', 'a ` b', ['strong'])])])
    expect(convert('- ítem \\`')).toEqual([block('k1', 'normal', [span('k2', 'ítem `')], { listItem: 'bullet', level: 1 })])
    expect(convert('[a\\`b](https://ejemplo.mx)')).toEqual([
      {
        _type: 'block',
        _key: 'k1',
        style: 'normal',
        markDefs: [{ _type: 'link', _key: 'k2', href: 'https://ejemplo.mx' }],
        children: [span('k3', 'a`b', ['k2'])],
      },
    ])
  })

  it('\\! produce un signo de exclamación literal y no abre una imagen (S4)', () => {
    expect(convert('¡Hola\\! Nos vemos\\!')).toEqual([block('k1', 'normal', [span('k2', '¡Hola! Nos vemos!')])])
    expect(convert('\\!\\[x\\](y)')).toEqual([block('k1', 'normal', [span('k2', '![x](y)')])])
    expect(convert('\\![x](https://ejemplo.mx)')).toEqual([
      {
        _type: 'block',
        _key: 'k1',
        style: 'normal',
        markDefs: [{ _type: 'link', _key: 'k3', href: 'https://ejemplo.mx' }],
        children: [span('k2', '!'), span('k4', 'x', ['k3'])],
      },
    ])
  })

  it('\\| produce una barra vertical literal, también al inicio de la línea (S4)', () => {
    expect(convert('\\| Día \\| Hora')).toEqual([block('k1', 'normal', [span('k2', '| Día | Hora')])])
    expect(convert('Intro\n\\|a\\|')).toEqual([block('k1', 'normal', [span('k2', 'Intro |a|')])])
    expect(convert('- \\| ítem')).toEqual([block('k1', 'normal', [span('k2', '| ítem')], { listItem: 'bullet', level: 1 })])
  })

  it('una barra invertida antes de cualquier otro carácter se conserva', () => {
    expect(convert('C:\\temp y \\n')).toEqual([block('k1', 'normal', [span('k2', 'C:\\temp y \\n')])])
    expect(convert('a \\# b \\- c \\>')).toEqual([block('k1', 'normal', [span('k2', 'a \\# b \\- c \\>')])])
  })
})

describe('enlaces (S27)', () => {
  it('[texto](https://…) crea una anotación link y un span con su clave', () => {
    expect(convert('Entrá a [la página](https://tepexidigital.com.mx/agenda) hoy')).toEqual([
      {
        _type: 'block',
        _key: 'k1',
        style: 'normal',
        markDefs: [{ _type: 'link', _key: 'k3', href: 'https://tepexidigital.com.mx/agenda' }],
        children: [span('k2', 'Entrá a '), span('k4', 'la página', ['k3']), span('k5', ' hoy')],
      },
    ])
  })

  it('acepta http: y mailto:', () => {
    expect(convert('[a](http://ejemplo.mx) y [b](mailto:hola@ejemplo.mx)')).toEqual([
      {
        _type: 'block',
        _key: 'k1',
        style: 'normal',
        markDefs: [
          { _type: 'link', _key: 'k2', href: 'http://ejemplo.mx' },
          { _type: 'link', _key: 'k5', href: 'mailto:hola@ejemplo.mx' },
        ],
        children: [span('k3', 'a', ['k2']), span('k4', ' y '), span('k6', 'b', ['k5'])],
      },
    ])
  })

  it('el texto del enlace puede llevar marcas, y el enlace puede estar dentro de una marca', () => {
    expect(convert('[**aquí**](https://ejemplo.mx) y **[allá](https://ejemplo.mx/b)**')).toEqual([
      {
        _type: 'block',
        _key: 'k1',
        style: 'normal',
        markDefs: [
          { _type: 'link', _key: 'k2', href: 'https://ejemplo.mx' },
          { _type: 'link', _key: 'k5', href: 'https://ejemplo.mx/b' },
        ],
        children: [span('k3', 'aquí', ['strong', 'k2']), span('k4', ' y '), span('k6', 'allá', ['strong', 'k5'])],
      },
    ])
  })

  it('un enlace dentro de un ítem de lista', () => {
    expect(convert('- [Boletos](https://ejemplo.mx/boletos)')).toEqual([
      {
        _type: 'block',
        _key: 'k1',
        style: 'normal',
        listItem: 'bullet',
        level: 1,
        markDefs: [{ _type: 'link', _key: 'k2', href: 'https://ejemplo.mx/boletos' }],
        children: [span('k3', 'Boletos', ['k2'])],
      },
    ])
  })

  it('rechaza un esquema distinto con el número de línea', () => {
    expect(errorsOf('Hola\n\n[clic](javascript:alert(1))')).toEqual([
      'Línea 3: el enlace "javascript:alert(1" no es válido; solo se admiten http:, https: o mailto:.',
    ])
    expect(errorsOf('[x](ftp://ejemplo.mx/a)')).toEqual([
      'Línea 1: el enlace "ftp://ejemplo.mx/a" no es válido; solo se admiten http:, https: o mailto:.',
    ])
    expect(errorsOf('[x](/agenda)')).toEqual([
      'Línea 1: el enlace "/agenda" no es válido; solo se admiten http:, https: o mailto:.',
    ])
  })

  it('rechaza un enlace sin dirección o con espacios', () => {
    expect(errorsOf('[x](https://)')).toEqual([
      'Línea 1: el enlace "https://" no es válido; solo se admiten http:, https: o mailto:.',
    ])
    expect(errorsOf('[x](https://a b.mx)')).toEqual([
      'Línea 1: el enlace "https://a b.mx" no es válido; solo se admiten http:, https: o mailto:.',
    ])
  })

  it('rechaza corchetes sin enlace completo', () => {
    const malformed = 'Línea 1: "[" sin enlace completo; usá [texto](https://…) o escribí "\\[" para el carácter literal.'
    expect(errorsOf('[solo texto]')).toEqual([malformed])
    expect(errorsOf('[sin cerrar')).toEqual([malformed])
    expect(errorsOf('[texto](https://ejemplo.mx')).toEqual([malformed])
    expect(errorsOf('[a [b](https://ejemplo.mx)')).toEqual([malformed])
  })

  it('rechaza un enlace sin texto y un "]" suelto', () => {
    expect(errorsOf('[](https://ejemplo.mx)')).toEqual(['Línea 1: el enlace no tiene texto.'])
    expect(errorsOf('a ] b')).toEqual(['Línea 1: "]" sin "[" correspondiente; escribí "\\]" para el carácter literal.'])
  })
})

describe('construcciones rechazadas con su línea (S27)', () => {
  it('# (título de nivel 1)', () => {
    expect(errorsOf('Hola\n\n# Título')).toEqual([
      'Línea 3: el título de nivel 1 ("# ") no se admite; usá "## ", "### " o "#### ".',
    ])
  })

  it('##### y más niveles', () => {
    expect(errorsOf('a\nb\n##### Muy chico')).toEqual([
      'Línea 3: los títulos de nivel 5 o más no se admiten; usá "## ", "### " o "#### ".',
    ])
    expect(errorsOf('###### Aún más chico')).toEqual([
      'Línea 1: los títulos de nivel 5 o más no se admiten; usá "## ", "### " o "#### ".',
    ])
  })

  it('listas anidadas por sangría', () => {
    expect(errorsOf('- Uno\n  - Anidado')).toEqual([
      'Línea 2: las listas anidadas (con sangría) no se admiten; escribí cada ítem sin sangría.',
    ])
    expect(errorsOf('1. Uno\n\n\t2. Anidado')).toEqual([
      'Línea 3: las listas anidadas (con sangría) no se admiten; escribí cada ítem sin sangría.',
    ])
  })

  it('títulos, citas y avisos con sangría, con su línea (S3)', () => {
    const indented =
      'los títulos, citas y avisos con sangría no se admiten; quitá la sangría del inicio de la línea.'
    expect(errorsOf('Hola\n\n  ## Título')).toEqual([`Línea 3: ${indented}`])
    expect(errorsOf(' ### Subtítulo')).toEqual([`Línea 1: ${indented}`])
    expect(errorsOf('\t#### Menor')).toEqual([`Línea 1: ${indented}`])
    expect(errorsOf('Intro\n   > Una cita')).toEqual([`Línea 2: ${indented}`])
    expect(errorsOf('\t!!! Llegá temprano')).toEqual([`Línea 1: ${indented}`])
    expect(errorsOf('> Cita\n  ## Dentro')).toEqual([`Línea 2: ${indented}`])
  })

  it('la sangría sin prefijo, o un prefijo sin su espacio, sigue siendo texto (S3)', () => {
    expect(convert('  ##sinespacio\n\n   >no es cita\n\n  !!!no es aviso\n\n  texto con sangría')).toEqual([
      block('k1', 'normal', [span('k2', '##sinespacio')]),
      block('k3', 'normal', [span('k4', '>no es cita')]),
      block('k5', 'normal', [span('k6', '!!!no es aviso')]),
      block('k7', 'normal', [span('k8', 'texto con sangría')]),
    ])
  })

  it('imágenes ![', () => {
    expect(errorsOf('Mirá\n![flyer](https://ejemplo.mx/a.jpg)')).toEqual([
      'Línea 2: las imágenes ("![") no se admiten en la descripción; la imagen va en "image"; escribí "\\!\\[" para el texto literal.',
    ])
  })

  it('código con comillas invertidas', () => {
    expect(errorsOf('Usá `código` acá')).toEqual([
      'Línea 1: el código con comillas invertidas ("`") no se admite; escribí "\\`" para el carácter literal.',
    ])
  })

  it('tablas con |', () => {
    const table = 'las tablas ("|") no se admiten; usá una lista, o escribí "\\|" para el carácter literal.'
    expect(errorsOf('Intro\n\n| Día | Hora |\n|---|---|\n| Sáb | 10:00 |')).toEqual([
      `Línea 3: ${table}`,
      `Línea 4: ${table}`,
      `Línea 5: ${table}`,
    ])
    expect(errorsOf('Día | Hora\n--|--')).toEqual([`Línea 2: ${table}`])
  })

  it('marcas sin cerrar, con la línea donde se abrieron', () => {
    expect(errorsOf('Hola **mundo')).toEqual(['Línea 1: la marca "**" no se cierra.'])
    expect(errorsOf('Uno\n\nDos *tres\ncuatro')).toEqual(['Línea 3: la marca "*" no se cierra.'])
    expect(errorsOf('a ==b')).toEqual(['Línea 1: la marca "==" no se cierra.'])
    expect(errorsOf('- ítem **sin cerrar')).toEqual(['Línea 1: la marca "**" no se cierra.'])
  })

  it('un prefijo sin texto', () => {
    expect(errorsOf('Hola\n- ')).toEqual(['Línea 2: falta el texto después de "- ".'])
    expect(errorsOf('## ')).toEqual(['Línea 1: falta el texto después de "## ".'])
    expect(errorsOf('3. ')).toEqual(['Línea 1: falta el texto después de "3. ".'])
    expect(errorsOf('****')).toEqual(['Línea 1: el texto está vacío.'])
  })

  it('junta todos los errores, en orden, con la numeración de líneas de Windows', () => {
    expect(errorsOf('# Uno\r\n\r\n```\r\nHola **x\r\n\r\n![a](b)')).toEqual([
      'Línea 1: el título de nivel 1 ("# ") no se admite; usá "## ", "### " o "#### ".',
      'Línea 3: el código con comillas invertidas ("`") no se admite; escribí "\\`" para el carácter literal.',
      'Línea 4: la marca "**" no se cierra.',
      'Línea 6: las imágenes ("![") no se admiten en la descripción; la imagen va en "image"; escribí "\\!\\[" para el texto literal.',
    ])
  })

  it('un error no deja bloques a medias', () => {
    expect(markdownToPortableText('Bien\n\n# Mal', keys())).toEqual({
      ok: false,
      errors: ['Línea 3: el título de nivel 1 ("# ") no se admite; usá "## ", "### " o "#### ".'],
    })
  })
})

describe('párrafos mezclados (S27)', () => {
  it('convierte una descripción completa en el estilo nuevo', () => {
    const text = [
      '## Qué te llevás',
      '',
      'Una tarde de **danza** y música, para toda la familia.',
      '',
      '- Entrada libre',
      '- Cupo limitado',
      '',
      '> La tradición se baila.',
      '',
      '!!! Llegá 15 minutos antes.',
      '',
      '1. Elegí tu lugar',
      '2. [Reservá aquí](https://ejemplo.mx/reservar)',
    ].join('\n')
    expect(convert(text)).toEqual([
      block('k1', 'h2', [span('k2', 'Qué te llevás')]),
      block('k3', 'normal', [span('k4', 'Una tarde de '), span('k5', 'danza', ['strong']), span('k6', ' y música, para toda la familia.')]),
      block('k7', 'normal', [span('k8', 'Entrada libre')], { listItem: 'bullet', level: 1 }),
      block('k9', 'normal', [span('k10', 'Cupo limitado')], { listItem: 'bullet', level: 1 }),
      block('k11', 'blockquote', [span('k12', 'La tradición se baila.')]),
      block('k13', 'notice', [span('k14', 'Llegá 15 minutos antes.')]),
      block('k15', 'normal', [span('k16', 'Elegí tu lugar')], { listItem: 'number', level: 1 }),
      {
        _type: 'block',
        _key: 'k17',
        style: 'normal',
        listItem: 'number',
        level: 1,
        markDefs: [{ _type: 'link', _key: 'k18', href: 'https://ejemplo.mx/reservar' }],
        children: [span('k19', 'Reservá aquí', ['k18'])],
      },
    ])
  })
})
