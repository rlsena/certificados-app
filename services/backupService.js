const Database = require('better-sqlite3');
const {
  finished,
  pipeline
} = require('stream/promises');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const tar = require('tar');

const db = require('../db/database');

const DIRETORIO_RAIZ = path.join(
  __dirname,
  '..'
);

const CAMINHO_BANCO = path.join(
  DIRETORIO_RAIZ,
  'db',
  'certificados.db'
);

const DIRETORIO_TEMPLATES = path.join(
  DIRETORIO_RAIZ,
  'uploads',
  'templates'
);

const DIRETORIO_PFX = path.join(
  DIRETORIO_RAIZ,
  'uploads',
  'pfx'
);

const DIRETORIO_CERTIFICADOS = path.join(
  DIRETORIO_RAIZ,
  'uploads',
  'certificados'
);

const CAMINHO_CHAVE_MESTRA = path.join(
  DIRETORIO_RAIZ,
  'storage',
  'secrets',
  'master.key'
);

const IDENTIFICADOR_BACKUP = Buffer.from(
  'CERTBACKUP01',
  'utf8'
);

const TAMANHO_SALT = 16;
const TAMANHO_IV = 12;
const TAMANHO_TAG = 16;

function normalizarNomeParaArquivo(nome) {
  const nomeNormalizado = String(
    nome || 'administrador'
  )
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

  return nomeNormalizado || 'administrador';
}

function criarTimestampArquivo(
  fusoHorario = 'UTC'
) {
  let formatador;

  try {
    formatador = new Intl.DateTimeFormat(
      'en-CA',
      {
        timeZone: fusoHorario,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23'
      }
    );
  } catch {
    formatador = new Intl.DateTimeFormat(
      'en-CA',
      {
        timeZone: 'UTC',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23'
      }
    );
  }

  const partes = Object.fromEntries(
    formatador
      .formatToParts(new Date())
      .filter(parte => parte.type !== 'literal')
      .map(parte => [
        parte.type,
        parte.value
      ])
  );

  return (
    `${partes.year}-${partes.month}-${partes.day}` +
    `_${partes.hour}-${partes.minute}-${partes.second}`
  );
}

function criarNomeArquivoBackup(
  nomeUsuario,
  fusoHorario
) {
  const timestamp = criarTimestampArquivo(
    fusoHorario
  );

  const usuario = normalizarNomeParaArquivo(
    nomeUsuario
  );

  return (
    `backup-certificados-${timestamp}-${usuario}` +
    '.certbackup'
  );
}

function derivarChaveBackup(
  senha,
  salt
) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      String(senha),
      salt,
      32,
      {
        N: 32768,
        r: 8,
        p: 1,
        maxmem: 128 * 1024 * 1024
      },
      (erro, chave) => {
        if (erro) {
          reject(erro);
          return;
        }

        resolve(chave);
      }
    );
  });
}

function copiarDiretorioSeExistir(
  origem,
  destino
) {
  if (!fs.existsSync(origem)) {
    fs.mkdirSync(
      destino,
      {
        recursive: true
      }
    );

    return;
  }

  fs.cpSync(
    origem,
    destino,
    {
      recursive: true
    }
  );
}

async function prepararConteudoBackup({
  usuario,
  fusoHorario
}) {
  const diretorioTemporario = fs.mkdtempSync(
    path.join(
      os.tmpdir(),
      'certificados-backup-'
    )
  );

  const diretorioConteudo = path.join(
    diretorioTemporario,
    'conteudo'
  );

  try {
    const destinoBanco = path.join(
      diretorioConteudo,
      'db',
      'certificados.db'
    );

    fs.mkdirSync(
      path.dirname(destinoBanco),
      {
        recursive: true
      }
    );

    await db.backup(destinoBanco);

    copiarDiretorioSeExistir(
      DIRETORIO_TEMPLATES,
      path.join(
        diretorioConteudo,
        'uploads',
        'templates'
      )
    );

    copiarDiretorioSeExistir(
      DIRETORIO_PFX,
      path.join(
        diretorioConteudo,
        'uploads',
        'pfx'
      )
    );

    copiarDiretorioSeExistir(
      DIRETORIO_CERTIFICADOS,
      path.join(
        diretorioConteudo,
        'uploads',
        'certificados'
      )
    );

    if (fs.existsSync(CAMINHO_CHAVE_MESTRA)) {
      const destinoChave = path.join(
        diretorioConteudo,
        'storage',
        'secrets',
        'master.key'
      );

      fs.mkdirSync(
        path.dirname(destinoChave),
        {
          recursive: true,
          mode: 0o700
        }
      );

      fs.copyFileSync(
        CAMINHO_CHAVE_MESTRA,
        destinoChave
      );

      fs.chmodSync(
        destinoChave,
        0o600
      );
    }

    const manifesto = {
      formato: 'CERTBACKUP01',
      criado_em: new Date().toISOString(),
      criado_por: {
        id: usuario.id,
        nome: usuario.nome
      }
    };

    fs.writeFileSync(
      path.join(
        diretorioConteudo,
        'manifesto.json'
      ),
      JSON.stringify(
        manifesto,
        null,
        2
      ),
      {
        encoding: 'utf8',
        mode: 0o600
      }
    );

    return {
      diretorioTemporario,
      diretorioConteudo,
      nomeArquivo: criarNomeArquivoBackup(
        usuario.nome,
        fusoHorario
      )
    };
  } catch (erro) {
    fs.rmSync(
      diretorioTemporario,
      {
        recursive: true,
        force: true
      }
    );

    throw erro;
  }
}


async function compactarConteudoBackup(
  diretorioTemporario,
  diretorioConteudo
) {
  const caminhoPacote = path.join(
    diretorioTemporario,
    'conteudo.tar.gz'
  );

  await tar.c(
    {
      gzip: true,
      file: caminhoPacote,
      cwd: diretorioConteudo,
      portable: true,
      noMtime: true
    },
    [
      '.'
    ]
  );

  return caminhoPacote;
}


async function criptografarPacoteBackup(
  caminhoPacote,
  diretorioTemporario,
  senha
) {
  const salt = crypto.randomBytes(
    TAMANHO_SALT
  );

  const iv = crypto.randomBytes(
    TAMANHO_IV
  );

  const chave = await derivarChaveBackup(
    senha,
    salt
  );

  const cipher = crypto.createCipheriv(
    'aes-256-gcm',
    chave,
    iv
  );

  const caminhoCriptografado = path.join(
    diretorioTemporario,
    'backup.certbackup'
  );

  const saida = fs.createWriteStream(
    caminhoCriptografado,
    {
      mode: 0o600
    }
  );

  try {
    saida.write(
      Buffer.concat([
        IDENTIFICADOR_BACKUP,
        salt,
        iv
      ])
    );

    await pipeline(
      fs.createReadStream(caminhoPacote),
      cipher,
      saida,
      {
        end: false
      }
    );

    saida.end(
      cipher.getAuthTag()
    );

    await finished(saida);

    return caminhoCriptografado;
  } catch (erro) {
    saida.destroy();

    if (fs.existsSync(caminhoCriptografado)) {
      fs.unlinkSync(caminhoCriptografado);
    }

    throw erro;
  }
}

async function descriptografarPacoteBackup(
  caminhoArquivo,
  diretorioTemporario,
  senha
) {
  const tamanhoCabecalho =
    IDENTIFICADOR_BACKUP.length +
    TAMANHO_SALT +
    TAMANHO_IV;

  const estatisticas = fs.statSync(
    caminhoArquivo
  );

  const tamanhoMinimo =
    tamanhoCabecalho +
    TAMANHO_TAG +
    1;

  if (estatisticas.size < tamanhoMinimo) {
    throw new Error(
      'O arquivo de backup está incompleto ou é inválido.'
    );
  }

  const descritor = fs.openSync(
    caminhoArquivo,
    'r'
  );

  try {
    const cabecalho = Buffer.alloc(
      tamanhoCabecalho
    );

    fs.readSync(
      descritor,
      cabecalho,
      0,
      tamanhoCabecalho,
      0
    );

    const identificador = cabecalho.subarray(
      0,
      IDENTIFICADOR_BACKUP.length
    );

    if (
      !identificador.equals(
        IDENTIFICADOR_BACKUP
      )
    ) {
      throw new Error(
        'O arquivo selecionado não é um backup válido do sistema.'
      );
    }

    const salt = cabecalho.subarray(
      IDENTIFICADOR_BACKUP.length,
      IDENTIFICADOR_BACKUP.length +
        TAMANHO_SALT
    );

    const iv = cabecalho.subarray(
      IDENTIFICADOR_BACKUP.length +
        TAMANHO_SALT,
      tamanhoCabecalho
    );

    const tag = Buffer.alloc(
      TAMANHO_TAG
    );

    fs.readSync(
      descritor,
      tag,
      0,
      TAMANHO_TAG,
      estatisticas.size - TAMANHO_TAG
    );

    const chave = await derivarChaveBackup(
      senha,
      salt
    );

    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      chave,
      iv
    );

    decipher.setAuthTag(tag);

    const caminhoPacote = path.join(
      diretorioTemporario,
      'conteudo-recuperado.tar.gz'
    );

    try {
      await pipeline(
        fs.createReadStream(
          caminhoArquivo,
          {
            start: tamanhoCabecalho,
            end:
              estatisticas.size -
              TAMANHO_TAG -
              1
          }
        ),
        decipher,
        fs.createWriteStream(
          caminhoPacote,
          {
            mode: 0o600
          }
        )
      );
    } catch {
      if (fs.existsSync(caminhoPacote)) {
        fs.unlinkSync(caminhoPacote);
      }

      throw new Error(
        'Senha incorreta ou arquivo de backup corrompido.'
      );
    }

    return caminhoPacote;
  } finally {
    fs.closeSync(descritor);
  }
}


async function criarBackup({
  usuario,
  senha,
  fusoHorario
}) {
  if (!senha) {
    throw new Error(
      'A senha do administrador é obrigatória.'
    );
  }

  const preparacao = await prepararConteudoBackup({
    usuario,
    fusoHorario
  });

  try {
    const caminhoPacote =
      await compactarConteudoBackup(
        preparacao.diretorioTemporario,
        preparacao.diretorioConteudo
      );

    const caminhoArquivo =
      await criptografarPacoteBackup(
        caminhoPacote,
        preparacao.diretorioTemporario,
        senha
      );

    return {
      caminhoArquivo,
      nomeArquivo: preparacao.nomeArquivo,
      diretorioTemporario:
        preparacao.diretorioTemporario
    };
  } catch (erro) {
    removerArquivosTemporarios(
      preparacao.diretorioTemporario
    );

    throw erro;
  }
}

function removerArquivosTemporarios(
  diretorioTemporario
) {
  const caminhoResolvido = path.resolve(
    diretorioTemporario
  );

  const pastaTemporaria = path.resolve(
    os.tmpdir()
  );

  const nomeDiretorio = path.basename(
    caminhoResolvido
  );

  if (
    path.dirname(caminhoResolvido) !==
      pastaTemporaria ||
    !nomeDiretorio.startsWith(
      'certificados-backup-'
    )
  ) {
    throw new Error(
      'Diretório temporário de backup inválido.'
    );
  }

  fs.rmSync(
    caminhoResolvido,
    {
      recursive: true,
      force: true
    }
  );
}

function validarEntradaDoPacote(
  caminhoEntrada,
  entrada
) {
  const caminhoNormalizado = String(
    caminhoEntrada
  )
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '');

  if (
    caminhoNormalizado === '' ||
    caminhoNormalizado === '.'
  ) {
    return;
  }

  const partes = caminhoNormalizado.split('/');

  if (
    path.posix.isAbsolute(caminhoNormalizado) ||
    /^[a-zA-Z]:/.test(caminhoNormalizado) ||
    partes.includes('..')
  ) {
    throw new Error(
      'O backup contém um caminho de arquivo inválido.'
    );
  }

  if (
    entrada.type === 'SymbolicLink' ||
    entrada.type === 'Link'
  ) {
    throw new Error(
      'O backup contém um tipo de arquivo não permitido.'
    );
  }

  const caminhosPermitidos = [
    'manifesto.json',
    'db/',
    'uploads/',
    'uploads/templates/',
    'uploads/pfx/',
    'uploads/certificados/',
    'storage/',
    'storage/secrets/'
  ];

  const permitido = caminhosPermitidos.some(
    caminhoPermitido =>
      caminhoNormalizado ===
        caminhoPermitido.replace(/\/$/, '') ||
      caminhoNormalizado.startsWith(
        caminhoPermitido
      )
  );

  if (!permitido) {
    throw new Error(
      'O backup contém arquivos não reconhecidos.'
    );
  }
}


async function extrairPacoteBackup(
  caminhoPacote,
  diretorioTemporario
) {
  let erroValidacao = null;

  await tar.t({
    file: caminhoPacote,
    onentry: entrada => {
      if (erroValidacao) {
        return;
      }

      try {
        validarEntradaDoPacote(
          entrada.path,
          entrada
        );
      } catch (erro) {
        erroValidacao = erro;
      }
    }
  });

  if (erroValidacao) {
    throw erroValidacao;
  }

  const diretorioExtraido = path.join(
    diretorioTemporario,
    'extraido'
  );

  fs.mkdirSync(
    diretorioExtraido,
    {
      recursive: true,
      mode: 0o700
    }
  );

  await tar.x({
    file: caminhoPacote,
    cwd: diretorioExtraido,
    strict: true,
    preservePaths: false
  });

  return diretorioExtraido;
}


function validarConteudoExtraido(
  diretorioExtraido
) {
  const caminhoManifesto = path.join(
    diretorioExtraido,
    'manifesto.json'
  );

  const caminhoBanco = path.join(
    diretorioExtraido,
    'db',
    'certificados.db'
  );

  if (
    !fs.existsSync(caminhoManifesto) ||
    !fs.existsSync(caminhoBanco)
  ) {
    throw new Error(
      'O backup não contém todos os arquivos obrigatórios.'
    );
  }

  let manifesto;

  try {
    manifesto = JSON.parse(
      fs.readFileSync(
        caminhoManifesto,
        'utf8'
      )
    );
  } catch {
    throw new Error(
      'O manifesto do backup é inválido.'
    );
  }

  if (manifesto.formato !== 'CERTBACKUP01') {
    throw new Error(
      'A versão do backup não é reconhecida.'
    );
  }

  const bancoBackup = new Database(
    caminhoBanco,
    {
      readonly: true,
      fileMustExist: true
    }
  );

  try {
    const integridade = bancoBackup
      .prepare('PRAGMA integrity_check')
      .get();

    if (
      !integridade ||
      Object.values(integridade)[0] !== 'ok'
    ) {
      throw new Error(
        'O banco de dados presente no backup está corrompido.'
      );
    }

    const tabelasObrigatorias = [
      'usuarios',
      'responsaveis',
      'templates_certificado',
      'campos_template',
      'treinamentos',
      'alunos_treinamentos',
      'solicitacoes_certificado',
      'configuracao_sistema'
    ];

    const tabelasEncontradas = bancoBackup
      .prepare(`
        SELECT name
        FROM sqlite_master
        WHERE type = 'table'
      `)
      .all()
      .map(tabela => tabela.name);

    const tabelaAusente =
      tabelasObrigatorias.find(
        tabela =>
          !tabelasEncontradas.includes(tabela)
      );

    if (tabelaAusente) {
      throw new Error(
        `O backup não contém a tabela obrigatória: ${tabelaAusente}.`
      );
    }
  } finally {
    bancoBackup.close();
  }

  const caminhoChave = path.join(
    diretorioExtraido,
    'storage',
    'secrets',
    'master.key'
  );

  const diretorioPfx = path.join(
    diretorioExtraido,
    'uploads',
    'pfx'
  );

  const possuiPfx =
    fs.existsSync(diretorioPfx) &&
    fs.readdirSync(diretorioPfx)
      .some(nome => nome !== '.gitkeep');

  if (possuiPfx) {
    if (!fs.existsSync(caminhoChave)) {
      throw new Error(
        'O backup possui certificados digitais, mas não contém a chave mestra.'
      );
    }

    const chave = fs.readFileSync(
      caminhoChave,
      'utf8'
    ).trim();

    if (!/^[a-fA-F0-9]{64}$/.test(chave)) {
      throw new Error(
        'A chave mestra presente no backup é inválida.'
      );
    }
  }

  return {
    manifesto,
    caminhoBanco,
    caminhoChave:
      fs.existsSync(caminhoChave)
        ? caminhoChave
        : null
  };
}

async function prepararRecuperacaoBackup({
  caminhoArquivo,
  senha
}) {
  if (!senha) {
    throw new Error(
      'A senha do backup é obrigatória.'
    );
  }

  const diretorioTemporario = fs.mkdtempSync(
    path.join(
      os.tmpdir(),
      'certificados-backup-'
    )
  );

  try {
    const caminhoPacote =
      await descriptografarPacoteBackup(
        caminhoArquivo,
        diretorioTemporario,
        senha
      );

    const diretorioExtraido =
      await extrairPacoteBackup(
        caminhoPacote,
        diretorioTemporario
      );

    const validacao =
      validarConteudoExtraido(
        diretorioExtraido
      );

    return {
      diretorioTemporario,
      diretorioExtraido,
      ...validacao
    };
  } catch (erro) {
    removerArquivosTemporarios(
      diretorioTemporario
    );

    throw erro;
  }
}

module.exports = {
  criarBackup,
  prepararRecuperacaoBackup,
  removerArquivosTemporarios
};
