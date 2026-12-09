import { PortableText } from '@portabletext/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { makeDescriptionComponents } from '@/lib/portable-text-components'

type Accent = 'primary' | 'secondary'

function span(key: string, text: string) {
  return { _type: 'span', _key: key, text, marks: [] }
}

function item(key: string, listItem: 'bullet' | 'number', text: string) {
  return { _type: 'block', _key: key, style: 'normal', listItem, level: 1, markDefs: [], children: [span(`${key}-s`, text)] }
}

function render(accent: Accent, value: unknown[]) {
  return renderToStaticMarkup(<PortableText value={value as never} components={makeDescriptionComponents(accent)} />)
}

describe.each([
  ['primary', 'marker:text-primary'],
  ['secondary', 'marker:text-secondary'],
] as const)('makeDescriptionComponents(%s) lists', (accent, marker) => {
  it('renders a bullet list as a visible ul with li items', () => {
    const html = render(accent, [item('a', 'bullet', 'Uno'), item('b', 'bullet', 'Dos')])
    const doc = firstTag(html)
    expect(doc.tag).toBe('ul')
    expect(doc.classes).toEqual(expect.arrayContaining(['list-disc', 'pl-6', marker]))
    expect(html).not.toContain('<ol')
    expect(html.match(/<li[ >]/g)).toHaveLength(2)
    expect(html).toContain('>Uno</li>')
    expect(html).toContain('>Dos</li>')
  })

  it('renders a numbered list as a visible ol with li items', () => {
    const html = render(accent, [item('a', 'number', 'Uno'), item('b', 'number', 'Dos')])
    const doc = firstTag(html)
    expect(doc.tag).toBe('ol')
    expect(doc.classes).toEqual(expect.arrayContaining(['list-decimal', 'pl-6', marker]))
    expect(html).not.toContain('<ul')
    expect(html.match(/<li[ >]/g)).toHaveLength(2)
    expect(html).toContain('>Uno</li>')
  })

  it('keeps the li spacing and text color classes', () => {
    const html = render(accent, [item('a', 'bullet', 'Uno')])
    expect(html).toMatch(/<li class="[^"]*text-stone[^"]*"/)
    expect(html).toMatch(/<li class="[^"]*pl-1[^"]*"/)
  })

  it('renders h2 exactly as before', () => {
    const html = render(accent, [
      { _type: 'block', _key: 'h', style: 'h2', markDefs: [], children: [span('h-s', 'Título')] },
    ])
    expect(html).toBe(
      '<h2 style="font-size:1.5rem;font-weight:700;margin-top:2rem;margin-bottom:0.75rem;line-height:1.3" class="font-heading text-text-primary">Título</h2>',
    )
  })
})

// Minimal first-tag parser: the markup comes from our own renderer, so no DOM is needed.
function firstTag(html: string) {
  const tag = /^<(\w+)([^>]*)>/.exec(html)
  const classes = /class="([^"]*)"/.exec(tag?.[2] ?? '')?.[1] ?? ''
  return { tag: tag?.[1], classes: classes.split(/\s+/).filter(Boolean) }
}
