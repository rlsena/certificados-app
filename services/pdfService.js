const fs = require('fs');
const { PDFDocument, rgb, StandardFonts } = require('pdf-lib');

function hexParaRgb(hex) {
  const limpo = hex.replace('#', '');
  const n = parseInt(limpo, 16);
  return {
    r: ((n >> 16) & 255) / 255,
    g: ((n >> 8) & 255) / 255,
    b: (n & 255) / 255,
  };
}

/**
 * Gera os bytes de um PDF de certificado: a imagem do template como página
 * inteira, com cada campo de texto desenhado na posição configurada.
 *
 * @param {object} template - registro de templates_certificado
 * @param {object[]} campos - registros de campos_template para esse template
 * @param {object} dados - valores por chave, ex: { nome: 'Fulano', cpf: '...', ... }
 */
async function gerarCertificadoPdf(template, campos, dados) {
  const pdfDoc = await PDFDocument.create();
  const imagemBytes = fs.readFileSync(template.imagem_path);

  const ehPng = /\.png$/i.test(template.imagem_path);
  const imagem = ehPng
    ? await pdfDoc.embedPng(imagemBytes)
    : await pdfDoc.embedJpg(imagemBytes);

  const page = pdfDoc.addPage([template.largura_px, template.altura_px]);
  page.drawImage(imagem, {
    x: 0,
    y: 0,
    width: template.largura_px,
    height: template.altura_px,
  });

  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

  for (const campo of campos) {
    const valor = String(dados[campo.chave] ?? '');
    if (!valor) continue;

    const cor = hexParaRgb(campo.cor || '#000000');
    // As coordenadas são definidas com origem no topo-esquerdo (como num editor visual);
    // o pdf-lib usa origem no canto inferior-esquerdo, então invertemos o Y.
    const yPdf = template.altura_px - campo.y;

    const largura = font.widthOfTextAtSize(valor, campo.tamanho_fonte);
    let x = campo.x;
    if (campo.alinhamento === 'center') x = campo.x - largura / 2;
    if (campo.alinhamento === 'right') x = campo.x - largura;

    page.drawText(valor, {
      x,
      y: yPdf,
      size: campo.tamanho_fonte,
      font,
      color: rgb(cor.r, cor.g, cor.b),
    });
  }

  return pdfDoc.save(); // Uint8Array
}

module.exports = { gerarCertificadoPdf };
