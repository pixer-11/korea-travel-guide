// Names written in angle brackets: a tour called <LiMiNaL>, <TUNNEL VISION>.
//
// Korean acts write the name of a tour or an album this way, and the guides copy
// it. To markdown "<LiMiNaL>" is an HTML tag, so the page said "It is a stop on
// Taemin's 2026-27 world tour ." with the name gone: 44 paragraphs of nine
// concert guides, in all five languages (2026-12-28). The title and the quick
// answer are printed as plain text and always had it, which is why nobody saw it.
//
// A tag in lower case that HTML has stays a tag. Everything else in brackets is a
// name, and a name is printed.

const HTML = new Set(`a abbr address area article aside audio b base bdi bdo blockquote body br button
  canvas caption center cite code col colgroup data datalist dd del details dfn dialog div dl dt em
  embed fieldset figcaption figure font footer form h1 h2 h3 h4 h5 h6 head header hgroup hr html i
  iframe img input ins kbd label legend li link main map mark menu meta meter nav noscript object ol
  optgroup option output p param picture pre progress q rp rt ruby s samp script search section select
  slot small source span strike strong style sub summary sup svg table tbody td template textarea
  tfoot th thead time title tr track tt u ul var video wbr`.split(/\s+/));

/** Is this piece of raw HTML really a name in brackets? */
export function bracketName(value) {
  const tag = /^<\/?([A-Za-z][A-Za-z0-9-]*)/.exec(value)?.[1];
  return Boolean(tag) && !HTML.has(tag);
}

/** The remark plugin (astro.config.mjs, markdown.remarkPlugins). */
export default function remarkBracketNames() {
  return (tree) => {
    const walk = (node) => {
      node.children?.forEach((child, i) => {
        if (child.type !== 'html' || !bracketName(child.value)) return walk(child);
        const text = { type: 'text', value: child.value };
        // On a line of its own the parser makes a block of it: that is a paragraph.
        const alone = ['root', 'blockquote', 'listItem', 'footnoteDefinition'].includes(node.type);
        node.children[i] = alone ? { type: 'paragraph', children: [text] } : text;
      });
    };
    walk(tree);
  };
}
