#!/usr/bin/env python3
"""Generate /llms.txt from the front page.

The front page (index.html) is the single source: this script reads its home view and writes the same
content as plain Markdown in the llms.txt layout (https://llmstxt.org), so the two cannot drift.

    python3 tools/build_llms.py            # rewrite llms.txt
    python3 tools/build_llms.py --check    # exit 1 if llms.txt is out of date

Standard library only.
"""
import re
import sys
from html.parser import HTMLParser
from urllib.parse import urljoin
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = 'https://zachconn.com/'
VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}
SKIP = {'svg', 'canvas', 'script', 'style'}


class Node:
    def __init__(self, tag, attrs, parent):
        self.tag, self.attrs, self.parent, self.kids = tag, dict(attrs), parent, []

    def has(self, cls):
        return cls in self.attrs.get('class', '').split()

    def walk(self):
        for k in self.kids:
            if isinstance(k, Node):
                yield k
                yield from k.walk()

    def all(self, cls=None, tag=None):
        return [n for n in self.walk() if (cls is None or n.has(cls)) and (tag is None or n.tag == tag)]

    def one(self, cls=None, tag=None):
        found = self.all(cls, tag)
        if not found:
            raise SystemExit(f'build_llms: nothing matches class={cls!r} tag={tag!r} under <{self.tag} class="{self.attrs.get("class", "")}">')
        return found[0]


class Tree(HTMLParser):
    """A small DOM: enough to read a well-formed page whose elements are all explicitly closed."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = self.cur = Node('#root', [], None)

    def handle_starttag(self, tag, attrs):
        node = Node(tag, attrs, self.cur)
        self.cur.kids.append(node)
        if tag not in VOID:
            self.cur = node

    def handle_startendtag(self, tag, attrs):
        self.cur.kids.append(Node(tag, attrs, self.cur))

    def handle_endtag(self, tag):
        n = self.cur
        while n is not self.root and n.tag != tag:
            n = n.parent
        if n is not self.root:
            self.cur = n.parent

    def handle_data(self, data):
        self.cur.kids.append(data)


def absolute(href, base=SITE):
    return urljoin(base, href)


def parse(path):
    tree = Tree()
    tree.feed(path.read_text(encoding='utf8'))
    return tree.root


def md(node, links=True):
    """Inline Markdown for a node: text, with links kept. Decorative and hidden content is dropped."""
    out = []
    for k in node.kids:
        if isinstance(k, str):
            out.append(k)
        elif k.tag in SKIP or k.attrs.get('aria-hidden') == 'true' or k.has('sr-only'):
            continue
        elif k.tag == 'a' and links and k.attrs.get('href'):
            out.append(f'[{md(k, False)}]({absolute(k.attrs["href"])})')
        elif k.tag == 'sub':
            out.append('_' + md(k, links))
        elif k.tag == 'sup':
            out.append('^' + md(k, links))
        else:
            out.append(md(k, links))
    text = ''.join(out).replace(' ', ' ').replace(' ', ' ').replace(' ', '')
    return re.sub(r'\s+', ' ', text).strip()


def text(node):
    return md(node, links=False)


def sentence(s):
    return s if s.endswith(('.', '?', '!')) else s + '.'


def experiments(sect, repo):
    """Each group label is followed by its cards. The section's own "more" link leads to a page of further cards."""
    title = text(sect.one(tag='h2'))

    def entries(cards, base):
        out = []
        for c in cards.all('card'):
            a = c.one('name').one(tag='a')
            url = absolute(a.attrs['href'], base)
            when = c.all('when')
            line = f'- [{text(a)}]({url})' + (f' ({text(when[0])})' if when else '') + f': {sentence(text(c.one("stat")))} {sentence(text(c.one("blurb")))}'
            slug = url.rsplit('#', 1)[-1]
            out.append(line + (f' Source: {repo[slug]}' if slug in repo else ''))
        return out + ['']

    L = []
    for n in sect.kids:
        if not isinstance(n, Node):
            continue
        if n.has('group'):
            notes = [text(t).lower() for t in n.walk() if t.has('tag') or t.has('aside')]
            L += [f'## {title}: {text(n.one(tag="h3"))}' + (f' ({" · ".join(notes)})' if notes else ''), '']
        elif n.has('cards'):
            L += entries(n, SITE)
    for a in sect.one('sect-head').all(tag='a'):
        href = a.attrs.get('href', '')
        page = ROOT / href / 'index.html'
        if href and not re.match(r'^([a-z][a-z0-9+.-]*:|#)', href) and page.exists():
            more = parse(page)
            L += [f'## {title}: {text(more.one(tag="h1"))}', '']
            for cards in more.all('cards'):
                L += entries(cards, SITE + href)
    return L


def systems(sect, repo):
    L = [f'## {text(sect.one(tag="h2"))}', '']
    for li in sect.one('systems').all(tag='li'):
        body = next(p for p in li.all(tag='p') if not p.has('stat'))
        L.append(f'- {text(li.one(tag="h3"))}: {sentence(text(li.one("stat")))} {md(body)}')
    return L + ['']


def writing(sect, repo):
    L = [f'## {text(sect.one(tag="h2"))}', '']
    for item in sect.all('item'):
        a = item.one(tag='h3').one(tag='a')
        L.append(f'- [{text(a)}]({absolute(a.attrs["href"])}): {sentence(text(item.one("kind")))} {md(item.one("by"))}')
    essays = sect.one('essays')
    L += ['', f'### {text(essays.one("kind"))}', '']
    L += [f'- [{text(a)}]({absolute(a.attrs["href"])})' for a in essays.one(tag='ol').all(tag='a')]
    return L + ['']


SECTIONS = {'experiments': experiments, 'systems': systems, 'writing': writing}


def build(html):
    tree = Tree()
    tree.feed(html)
    home = tree.root.one('home')
    repo = dict(re.findall(r'<section class="proj" data-page="([^"]+)".*?<a class="oss-link" href="([^"]+)"', html, re.S))
    L = []

    hero = home.one('hero')
    L += [f'# {text(hero.one(tag="h1"))}', '', f'> {text(hero.one("bio"))}', '']
    thesis = hero.one('thesis')
    L += [f'{text(thesis.one("label"))}: {text(thesis.one("thesis-text"))}', '']

    # The sections, in the order the page puts them.
    for sect in home.all('sect'):
        name = sect.attrs.get('id')
        if name not in SECTIONS:
            raise SystemExit(f'build_llms: no writer for section #{name}')
        L += SECTIONS[name](sect, repo)

    foot = home.one('foot')
    L += ['## Contact', '']
    for a in foot.one('contact-links').all(tag='a'):
        L.append(f'- [{text(a)}]({absolute(a.attrs["href"])})')
    L += [f'- {text(foot.one("where"))}', f'- {text(foot.one("meta").one(tag="span"))}', '']

    # The long-form page: named as the masthead names it, described by the note under the essays.
    more = home.one('essays').one('more')
    href = more.one(tag='a').attrs['href']
    name = next((text(a) for nav in tree.root.all(tag='nav') for a in nav.all(tag='a') if a.attrs.get('href') == href), 'More')
    L += ['## Optional', '', f'- [{name}]({absolute(href)}): {md(more, links=False).rsplit(":", 1)[0]}.', '']
    return '\n'.join(L)


def main():
    out = build((ROOT / 'index.html').read_text(encoding='utf8'))
    target = ROOT / 'llms.txt'
    if '--check' in sys.argv:
        ok = target.exists() and target.read_text(encoding='utf8') == out
        print('llms.txt is up to date' if ok else 'llms.txt is out of date: run python3 tools/build_llms.py')
        sys.exit(0 if ok else 1)
    target.write_text(out, encoding='utf8')
    print(f'wrote {target.relative_to(ROOT)} ({len(out.encode("utf8"))} bytes)')


if __name__ == '__main__':
    main()
