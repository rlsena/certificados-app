const fs = require('fs');
const path = require('path');

const PASTA_LOGS = path.join(
  __dirname,
  '..',
  'storage',
  'logs'
);

const CAMINHO_LOG = path.join(
  PASTA_LOGS,
  'config.log'
);

const RETENCAO_MS =
  90 * 24 * 60 * 60 * 1000;

function limparValor(valor) {
  return String(valor ?? '')
    .replace(/[\r\n|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function garantirArquivoLog() {
  if (!fs.existsSync(PASTA_LOGS)) {
    fs.mkdirSync(PASTA_LOGS, {
      recursive: true,
      mode: 0o700
    });
  }

  if (!fs.existsSync(CAMINHO_LOG)) {
    fs.closeSync(
      fs.openSync(
        CAMINHO_LOG,
        'a',
        0o600
      )
    );
  }
}

function aplicarRetencao() {
  garantirArquivoLog();

  const agora = Date.now();
  const limite = agora - RETENCAO_MS;

  const conteudo = fs.readFileSync(
    CAMINHO_LOG,
    'utf8'
  );

  const linhasMantidas = conteudo
    .split('\n')
    .filter(Boolean)
    .filter(linha => {
      const dataTexto = linha.split(' | ')[0];
      const data = Date.parse(dataTexto);

      // Preserva linhas que não puderem ser interpretadas.
      return Number.isNaN(data) || data >= limite;
    });

  const novoConteudo = linhasMantidas.length
    ? `${linhasMantidas.join('\n')}\n`
    : '';

  fs.writeFileSync(
    CAMINHO_LOG,
    novoConteudo,
    {
      encoding: 'utf8',
      mode: 0o600
    }
  );
}

function registrarAtividade({
  usuario,
  acao,
  resultado,
  detalhes = ''
}) {
  aplicarRetencao();

  const usuarioId = limparValor(usuario?.id);
  const usuarioNome = limparValor(usuario?.nome);
  const acaoLimpa = limparValor(acao);
  const resultadoLimpo = limparValor(resultado);
  const detalhesLimpos = limparValor(detalhes);

  const partes = [
    new Date().toISOString(),
    `usuario_id=${usuarioId || 'desconhecido'}`,
    `usuario=${usuarioNome || 'desconhecido'}`,
    `acao=${acaoLimpa}`,
    `resultado=${resultadoLimpo}`
  ];

  if (detalhesLimpos) {
    partes.push(`detalhes=${detalhesLimpos}`);
  }

  fs.appendFileSync(
    CAMINHO_LOG,
    `${partes.join(' | ')}\n`,
    {
      encoding: 'utf8',
      mode: 0o600
    }
  );
}

function obterCaminhoLog() {
  aplicarRetencao();
  return CAMINHO_LOG;
}

module.exports = {
  registrarAtividade,
  obterCaminhoLog
};
