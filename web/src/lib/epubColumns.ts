/**
 * Mede quantas colunas (paginas) um capitulo ocupa no fluxo de leitura.
 *
 * O leitor usa o proprio layout do navegador: um bloco com `column-width`
 * igual a largura util e altura fixa distribui o texto em colunas do tamanho
 * de uma pagina. Contar as colunas e mais fiel do que estimar palavras e
 * funciona com paragrafos, listas, citacoes e titulos.
 *
 * O elemento de medida recebe `epub-flow` para herdar a mesma tipografia do
 * leitor; os estilos estruturais ficam inline para nao depender do layout da
 * tela. Em ambiente sem layout (teste/jsdom) devolve 1.
 */

export interface ColumnBox {
  width: number;
  height: number;
  gap: number;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
}

function positive(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.floor(value));
}

export function measureColumns(html: string, box: ColumnBox): number {
  if (typeof document === "undefined" || !document.body) return 1;

  const width = positive(box.width);
  const height = positive(box.height);
  const gap = Number.isFinite(box.gap) ? Math.max(0, Math.floor(box.gap)) : 0;

  const node = document.createElement("div");
  node.className = "epub-flow epub-flow--measure";
  node.setAttribute("aria-hidden", "true");
  node.style.position = "absolute";
  node.style.left = "-99999px";
  node.style.top = "0";
  node.style.visibility = "hidden";
  node.style.pointerEvents = "none";
  node.style.boxSizing = "content-box";
  node.style.width = `${width}px`;
  node.style.height = `${height}px`;
  node.style.columnWidth = `${width}px`;
  node.style.columnGap = `${gap}px`;
  node.style.columnFill = "auto";
  node.style.fontFamily = box.fontFamily;
  node.style.fontSize = `${box.fontSize}px`;
  node.style.lineHeight = String(box.lineHeight);
  node.style.textAlign = "justify";
  node.innerHTML = html;

  document.body.appendChild(node);
  try {
    const measured = node.scrollWidth;
    if (!Number.isFinite(measured) || measured <= width) return 1;
    return Math.max(1, Math.round((measured + gap) / (width + gap)));
  } finally {
    node.remove();
  }
}
