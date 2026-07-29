const fs = require('fs');
const crypto = require('crypto');
const { PDFDocument } = require('pdf-lib');
const {
  pdflibAddPlaceholder
} = require('@signpdf/placeholder-pdf-lib');
const signpdf = require('@signpdf/signpdf').default;
const { P12Signer } = require('@signpdf/signer-p12');
const {
  SUBFILTER_ETSI_CADES_DETACHED
} = require('@signpdf/utils');

/**
 * Incorpora uma assinatura digital PAdES ao PDF.
 *
 * @param {Buffer} pdfBuffer PDF ainda não assinado.
 * @param {string} pfxPath Caminho do certificado A1.
 * @param {string} senhaPfx Senha descriptografada do certificado.
 * @param {object} dadosAssinatura Informações exibidas no painel de assinatura.
 * @returns {{ pdfAssinado: Buffer, hashSha256: string }}
 */
async function assinarPdf(
  pdfBuffer,
  pfxPath,
  senhaPfx,
  dadosAssinatura = {}
) {
  const certificadoBuffer = fs.readFileSync(pfxPath);

  const pdfDoc = await PDFDocument.load(pdfBuffer);

  pdflibAddPlaceholder({
    pdfDoc,
    reason:
      dadosAssinatura.motivo ||
      'Emissão de certificado de conclusão',
    contactInfo: dadosAssinatura.email || '',
    name:
      dadosAssinatura.nome ||
      'Responsável pelo certificado',
    location: dadosAssinatura.local || 'Brasil',
    signingTime: new Date(),
    signatureLength: 32768,
    subFilter: SUBFILTER_ETSI_CADES_DETACHED
  });

  const pdfComPlaceholder = Buffer.from(
    await pdfDoc.save({
      useObjectStreams: false
    })
  );

  const signer = new P12Signer(
    certificadoBuffer,
    {
      passphrase: senhaPfx
    }
  );

  const pdfAssinado = Buffer.from(
    await signpdf.sign(
      pdfComPlaceholder,
      signer
    )
  );

  const hashSha256 = crypto
    .createHash('sha256')
    .update(pdfAssinado)
    .digest('hex');

  return {
    pdfAssinado,
    hashSha256
  };
}

module.exports = {
  assinarPdf
};
