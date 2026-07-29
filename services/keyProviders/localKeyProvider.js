const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DIRETORIO_SEGREDOS = path.join(
  __dirname,
  '..',
  '..',
  'storage',
  'secrets'
);

const ARQUIVO_CHAVE = path.join(
  DIRETORIO_SEGREDOS,
  'master.key'
);

function validarChave(chave) {
  return /^[a-fA-F0-9]{64}$/.test(chave);
}

function garantirDiretorio() {
  if (!fs.existsSync(DIRETORIO_SEGREDOS)) {
    fs.mkdirSync(DIRETORIO_SEGREDOS, {
      recursive: true,
      mode: 0o700
    });
  }

  fs.chmodSync(DIRETORIO_SEGREDOS, 0o700);
}

function lerChaveExistente() {
  if (!fs.existsSync(ARQUIVO_CHAVE)) {
    return null;
  }

  const chave = fs.readFileSync(ARQUIVO_CHAVE, 'utf8').trim();

  if (!validarChave(chave)) {
    throw new Error(
      `A chave armazenada em ${ARQUIVO_CHAVE} é inválida.`
    );
  }

  fs.chmodSync(ARQUIVO_CHAVE, 0o600);

  return chave;
}

function criarChave() {
  garantirDiretorio();

  const chave = crypto.randomBytes(32).toString('hex');

  fs.writeFileSync(ARQUIVO_CHAVE, `${chave}\n`, {
    encoding: 'utf8',
    mode: 0o600,
    flag: 'wx'
  });

  fs.chmodSync(ARQUIVO_CHAVE, 0o600);

  console.log(
    `[SEGURANÇA] Chave mestra local criada em ${ARQUIVO_CHAVE}.`
  );

  return chave;
}

async function obterMasterKey() {
  garantirDiretorio();

  const chaveExistente = lerChaveExistente();

  if (chaveExistente) {
    return chaveExistente;
  }

  return criarChave();
}

module.exports = {
  obterMasterKey
};
