const crypto = require('crypto');
const { obterMasterKey } = require('./keyProvider');

const ALGORITHM = 'aes-256-gcm';

async function obterChaveMestra() {
  const chave = await obterMasterKey();

  if (!chave || !/^[a-fA-F0-9]{64}$/.test(chave)) {
    throw new Error(
      'A chave mestra retornada pelo provider é inválida.'
    );
  }

  return Buffer.from(chave, 'hex');
}

/**
 * Criptografa um texto, como a senha do certificado A1,
 * usando AES-256-GCM.
 *
 * O resultado contém:
 * IV + tag de autenticação + conteúdo cifrado,
 * tudo convertido para Base64.
 */
async function criptografar(textoPlano) {
  if (typeof textoPlano !== 'string') {
    throw new TypeError(
      'O valor informado para criptografia precisa ser uma string.'
    );
  }

  const chave = await obterChaveMestra();
  const iv = crypto.randomBytes(12);

  const cipher = crypto.createCipheriv(
    ALGORITHM,
    chave,
    iv
  );

  const cifrado = Buffer.concat([
    cipher.update(textoPlano, 'utf8'),
    cipher.final()
  ]);

  const tag = cipher.getAuthTag();

  return Buffer.concat([
    iv,
    tag,
    cifrado
  ]).toString('base64');
}

/**
 * Descriptografa o texto produzido por criptografar().
 */
async function descriptografar(base64) {
  if (typeof base64 !== 'string' || !base64.trim()) {
    throw new TypeError(
      'O valor informado para descriptografia precisa ser uma string Base64.'
    );
  }

  const chave = await obterChaveMestra();
  const dados = Buffer.from(base64, 'base64');

  if (dados.length < 29) {
    throw new Error(
      'O conteúdo criptografado é inválido ou está incompleto.'
    );
  }

  const iv = dados.subarray(0, 12);
  const tag = dados.subarray(12, 28);
  const cifrado = dados.subarray(28);

  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    chave,
    iv
  );

  decipher.setAuthTag(tag);

  const decifrado = Buffer.concat([
    decipher.update(cifrado),
    decipher.final()
  ]);

  return decifrado.toString('utf8');
}

module.exports = {
  criptografar,
  descriptografar
};
