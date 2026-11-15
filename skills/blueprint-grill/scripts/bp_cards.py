"""Build a decision-cards page (blueprint markdown). Import: sys.path.insert(0, <this dir>); from bp_cards import *
Drawing helpers return SVG fragments with theme tokens; figure() wraps one in :::svg; card() builds one question."""
import re

KIND = {'Business': ('purple', 'what users, the spec or the requirement expects'),
        'Technical': ('info', 'design, data, code, contract'),
        'Process': ('gray', 'how the team works')}
AREA_COLOR = 'teal'

def esc(s): return s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')

# ---- drawing helpers (640-wide viewBox) -------------------------------------------------
ROLE = {'good': 'success', 'bad': 'danger', 'warn': 'warning', 'info': 'info'}

def text(x, y, s, size=12, anchor='start', tok='--text-base', bold=False):
    b = ' font-weight="600"' if bold else ''
    return f'<text x="{x}" y="{y}" font-size="{size}" text-anchor="{anchor}"{b} style="fill:var({tok})">{esc(s)}</text>'

def box(x, y, w, title, rows, dashed=False):
    """Titled box of (key, value, highlight) rows; highlight: good|bad|warn|info|mute|None. Returns (svg, height)."""
    h = 26 + len(rows) * 22 + 4
    d = ' stroke-dasharray="5 4"' if dashed else ''
    o = f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" style="fill:var(--bg-surface);stroke:var(--border-color)" stroke-width="1.5"{d}/>'
    o += f'<text x="{x+10}" y="{y+17}" font-size="10" style="fill:var(--text-muted)" letter-spacing="0.5">{esc(title.upper())}</text>'
    for i, (k, v, hl) in enumerate(rows):
        yy = y + 26 + i * 22
        if hl in ROLE:
            r = ROLE[hl]
            o += f'<rect x="{x+4}" y="{yy}" width="{w-8}" height="20" rx="4" style="fill:var(--c-{r}-bg)"/>'
            kc = vc = f'var(--c-{r}-text)'
        elif hl == 'mute':
            kc = vc = 'var(--text-faint)'
        else:
            kc, vc = 'var(--text-muted)', 'var(--text-base)'
        o += f'<text x="{x+10}" y="{yy+14}" font-size="12" style="fill:{kc}">{esc(k)}</text>'
        o += f'<text x="{x+w-10}" y="{yy+14}" font-size="12" font-weight="600" text-anchor="end" style="fill:{vc}">{esc(v)}</text>'
    return o, h

def arrow(x1, x2, y, label=''):
    o = f'<line x1="{x1}" y1="{y}" x2="{x2-6}" y2="{y}" style="stroke:var(--text-muted)" stroke-width="2"/>'
    o += f'<polygon points="{x2},{y} {x2-8},{y-5} {x2-8},{y+5}" style="fill:var(--text-muted)"/>'
    if label:
        o += f'<text x="{(x1+x2)/2}" y="{y-8}" font-size="10" text-anchor="middle" style="fill:var(--text-muted)">{esc(label)}</text>'
    return o

def varrow(x, y1, y2):
    return (f'<line x1="{x}" y1="{y1}" x2="{x}" y2="{y2-6}" style="stroke:var(--text-muted)" stroke-width="2"/>'
            f'<polygon points="{x},{y2} {x-5},{y2-8} {x+5},{y2-8}" style="fill:var(--text-muted)"/>')

def figure(body, vh, title, caption=''):
    """Wrap SVG fragments as a :::svg block, viewBox 640 x vh."""
    a = f'title="{title}"' + (f' caption="{caption}"' if caption else '')
    return f':::svg{{{a}}}\n<svg viewBox="0 0 640 {vh}">{body}</svg>\n:::\n'

def flow(has, msg, now, alt, caption='Example data, not real.'):
    """Before -> input -> result (the pick), with the other option under the result. Each arg: (title, rows)."""
    b1, h1 = box(0, 0, 185, *has); b2, h2 = box(220, 0, 185, *msg)
    b3, h3 = box(440, 0, 200, *now); b4, h4 = box(440, h3 + 10, 200, *alt, dashed=True)
    m = max(h1, h2) // 2
    return figure(b1 + arrow(187, 218, m, 'sent') + b2 + arrow(407, 438, m, 'pick') + b3 + b4,
                  h3 + 10 + h4 + 2, 'Example: before and after', caption)

# ---- cards ------------------------------------------------------------------------------
def chips(kinds, areas):
    c = ' '.join(f':chip[{k}]{{{KIND[k][0]}}}' for k in kinds)
    a = ' '.join(f':chip[{x}]{{{AREA_COLOR if x != "Other" else "gray"}}}' for x in areas)
    return f'**Category:** {c} {a}'.strip()

def card(qid, n, title, kinds, areas, context, question, picture, options):
    """options: [(title, why_or_risk_or_undo, is_pick)], pick first. picture: figure() output, a table, or ''."""
    t = title.replace('`', '').replace('"', "'")
    s = f':::question{{id="{qid}" title="{n} {t}"}}\n{chips(kinds, areas)}\n\n**Context:** {context}\n\n{picture}\n**Question:** {question}\n\n'
    for ot, ob, pick in options:
        s += f':::option{{title="{ot.replace(chr(34), chr(39))}"{" rec" if pick else ""}}}\n{ob or "No further reason."}\n:::\n'
    return s + ':::\n'

def legend(used, area_doc):
    """used: [(kinds, areas)] of all cards; area_doc: {area: one-line meaning}. Lists only the categories used."""
    kinds = [k for k in KIND if any(k in ks for ks, _ in used)]
    areas = [a for a in area_doc if any(a in ar for _, ar in used)]
    s = ':::info{title="How to read the chips"}\n'
    for k in kinds: s += f'- :chip[{k}]{{{KIND[k][0]}}} {KIND[k][1]}\n'
    for a in areas: s += f'- :chip[{a}]{{{AREA_COLOR if a != "Other" else "gray"}}} {area_doc[a]}\n'
    return s + ':::\n'

def done_cards(items):
    """items: [(title, body)] of undoable acts already done; the user vetoes by number."""
    s = ':::cards{cols=1}\n'
    for t, b in items: s += f':::card{{title="{t}"}}\n{b}\n:::\n'
    return s + ':::\n'

def page(title, answer, intro, legend_md, cards, done=None, warning=None):
    out = [f'# {title}\n', f':::tip{{title="Answer"}}\n{answer}\n:::\n', intro + '\n', legend_md] + cards + [':::qa-copy\n:::\n']
    if done: out += ['## Done, veto by number\n', 'Nothing here needs an answer. Say a number to undo it.\n', done]
    if warning: out.append(f':::warning{{title="Not decided"}}\n{warning}\n:::\n')
    return '\n'.join(out)

def write(path, md):
    ids = re.findall(r'question\{id="([^"]+)"', md)
    assert len(ids) == len(set(ids)), 'duplicate question id'
    open(path, 'w', encoding='utf-8', newline='\n').write(md)
