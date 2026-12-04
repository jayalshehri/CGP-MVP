import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";

const wordNS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

function wordAncestor(node: Element, name: string) {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    if (parent.namespaceURI === wordNS && parent.localName === name) return parent;
  }
  return null;
}

export type PolicyLayout =
  | { type: "paragraph"; indices: number[]; style: string }
  | { type: "table"; rows: { span: number; content: PolicyLayout[] }[][] };

export function readPolicyDocument(bytes: Uint8Array) {
  let expanded = 0;
  const files = unzipSync(bytes, { filter(entry) {
    expanded += entry.originalSize;
    if (expanded > 32 * 1024 * 1024) throw new Error("document too large");
    return true;
  }});
  const path = "word/document.xml";
  const xml = new DOMParser().parseFromString(strFromU8(files[path]), "application/xml");
  if (xml.doctype || xml.getElementsByTagName("parsererror").length) throw new Error("invalid document");
  const blocks: { nodes: Element[]; text: string }[] = [];
  const paragraphs = new Map<Element, number[]>();
  // Keep field instructions, drawing text, and non-text elements in the original package.
  for (const p of Array.from(xml.getElementsByTagNameNS(wordNS, "p"))) {
    if (wordAncestor(p, "txbxContent") || wordAncestor(p, "del")) continue;
    const indices: number[] = [];
    paragraphs.set(p,indices);
    let nodes: Element[] = [];
    const finish = () => {
      const text = nodes.map(n => n.textContent).join("");
      if (nodes.length && (text.trim() || wordAncestor(p,"tc"))) {
        indices.push(blocks.length);
        blocks.push({nodes,text});
      }
      nodes = [];
    };
    for (const n of Array.from(p.getElementsByTagNameNS(wordNS, "*"))) {
      if (wordAncestor(n, "p") !== p || wordAncestor(n, "del")) continue;
      if (n.localName === "t") nodes.push(n);
      if (["br", "tab", "fldChar", "drawing"].includes(n.localName)) finish();
    }
    finish();
    if (!indices.length && wordAncestor(p,"tc") && !p.getElementsByTagNameNS(wordNS,"drawing").length &&
        !p.getElementsByTagNameNS(wordNS,"pict").length && !p.getElementsByTagNameNS(wordNS,"t").length) {
      const run = xml.createElementNS(wordNS,"w:r");
      const text = xml.createElementNS(wordNS,"w:t");
      run.append(text); p.append(run);
      indices.push(blocks.length); blocks.push({nodes:[text],text:""});
    }
  }
  function layout(parent: Element): PolicyLayout[] {
    const content: PolicyLayout[] = [];
    for (const el of Array.from(parent.children)) {
      if (el.localName === "p" && el.namespaceURI === wordNS) {
        const indices = paragraphs.get(el);
        if (indices?.length) {
          const style = el.getElementsByTagNameNS(wordNS,"pStyle")[0]?.getAttributeNS(wordNS,"val") ?? "";
          content.push({type:"paragraph", indices, style});
        }
      } else if (el.localName === "tbl" && el.namespaceURI === wordNS) {
        const rows = Array.from(el.getElementsByTagNameNS(wordNS,"tr"))
          .filter(row => wordAncestor(row,"tbl") === el)
          .map(row => Array.from(row.getElementsByTagNameNS(wordNS,"tc"))
            .filter(cell => wordAncestor(cell,"tr") === row)
            .map(cell => ({
              span: Number(cell.getElementsByTagNameNS(wordNS,"gridSpan")[0]?.getAttributeNS(wordNS,"val")) || 1,
              content:layout(cell)
            })));
        const firstCell = rows[0]?.[0]?.content[0];
        if (firstCell?.type === "paragraph" && firstCell.indices.map(i => blocks[i].text).join("").trim() === "التوقيع")
          rows.forEach(row => row.reverse());
        content.push({type:"table",rows});
      } else if (el.localName !== "del") content.push(...layout(el));
    }
    return content;
  }
  const body = xml.getElementsByTagNameNS(wordNS,"body")[0];
  if (!body) throw new Error("missing body");
  const documentLayout = layout(body);
  if (!blocks.length) throw new Error("empty document");
  return { blocks, layout:documentLayout, file(values: string[], name: string) {
    // Work on a copy so retries always start from the same revision.
    const copy = xml.cloneNode(true) as Document;
    const originals = Array.from(xml.getElementsByTagNameNS(wordNS, "t"));
    const copies = Array.from(copy.getElementsByTagNameNS(wordNS, "t"));
    const byNode = new Map(originals.map((n, i) => [n, copies[i]]));
    blocks.forEach(({nodes,text}, index) => {
      const value = values[index];
      if (text === value) return;
      let start = 0, end = 0;
      while (start < text.length && start < value.length && text[start] === value[start]) start++;
      while (end < text.length-start && end < value.length-start && text[text.length-1-end] === value[value.length-1-end]) end++;
      let offset = 0, inserted = false;
      for (const node of nodes) {
        const old = node.textContent ?? "";
        const next = offset + old.length;
        const target = byNode.get(node)!;
        if (next >= start && offset <= text.length-end) {
          const prefix = old.slice(0, Math.max(0, start-offset));
          const replacement = inserted ? "" : value.slice(start, value.length-end);
          const suffix = old.slice(Math.max(0,text.length-end-offset));
          const lines = (prefix + replacement + suffix).split("\n");
          target.textContent = lines[0];
          target.setAttributeNS("http://www.w3.org/XML/1998/namespace","xml:space","preserve");
          let previous = target;
          for (const line of lines.slice(1)) {
            const br = copy.createElementNS(wordNS,"w:br");
            const runText = target.cloneNode(false) as Element;
            runText.textContent = line;
            previous.after(br, runText);
            previous = runText;
          }
          const sdt = wordAncestor(target,"sdt");
          sdt?.getElementsByTagNameNS(wordNS,"showingPlcHdr")[0]?.remove();
          inserted = true;
        }
        offset = next;
      }
    });
    const archive = zipSync({...files, [path]:strToU8(new XMLSerializer().serializeToString(copy))});
    return new File([new Uint8Array(archive)], name, {type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"});
  }};
}
export type PolicyDocument = ReturnType<typeof readPolicyDocument>;
