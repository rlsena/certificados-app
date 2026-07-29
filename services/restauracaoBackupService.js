const fs = require('fs');
const path = require('path');

const db = require('../db/database');

const DIRETORIO_RAIZ = path.join(
  __dirname,
  '..'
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

const DIRETORIO_SEGREDOS = path.join(
  DIRETORIO_RAIZ,
  'storage',
  'secrets'
);

const TABELAS_RESTAURACAO = [
  'usuarios',
  'responsaveis',
  'templates_certificado',
  'campos_template',
  'treinamentos',
  'alunos_treinamentos',
  'solicitacoes_certificado',
  'configuracao_sistema'
];

function garantirDiretorio(
  caminhoDiretorio,
  modo = 0o700
) {
  fs.mkdirSync(
    caminhoDiretorio,
    {
      recursive: true,
      mode: modo
    }
  );
}

function limparDiretorio(
  caminhoDiretorio
) {
  garantirDiretorio(caminhoDiretorio);

  const itens = fs.readdirSync(
    caminhoDiretorio,
    {
      withFileTypes: true
    }
  );

  for (const item of itens) {
    if (item.name === '.gitkeep') {
      continue;
    }

    const caminhoItem = path.join(
      caminhoDiretorio,
      item.name
    );

    if (item.isDirectory()) {
      fs.rmSync(
        caminhoItem,
        {
          recursive: true,
          force: true
        }
      );
    } else {
      fs.unlinkSync(caminhoItem);
    }
  }
}

function copiarConteudoDiretorio(
  origem,
  destino
) {
  garantirDiretorio(destino);

  if (!fs.existsSync(origem)) {
    return;
  }

  const itens = fs.readdirSync(
    origem,
    {
      withFileTypes: true
    }
  );

  for (const item of itens) {
    if (item.name === '.gitkeep') {
      continue;
    }

    fs.cpSync(
      path.join(origem, item.name),
      path.join(destino, item.name),
      {
        recursive: true
      }
    );
  }
}

function criarCopiaSegurancaArquivos(
  diretorioTrabalho
) {
  const diretorioAnterior = path.join(
    diretorioTrabalho,
    'estado-anterior'
  );

  copiarConteudoDiretorio(
    DIRETORIO_TEMPLATES,
    path.join(
      diretorioAnterior,
      'uploads',
      'templates'
    )
  );

  copiarConteudoDiretorio(
    DIRETORIO_PFX,
    path.join(
      diretorioAnterior,
      'uploads',
      'pfx'
    )
  );

  copiarConteudoDiretorio(
    DIRETORIO_CERTIFICADOS,
    path.join(
      diretorioAnterior,
      'uploads',
      'certificados'
    )
  );

  const chaveAtual = path.join(
    DIRETORIO_SEGREDOS,
    'master.key'
  );

  const chaveExistia = fs.existsSync(
    chaveAtual
  );

  if (chaveExistia) {
    const destinoChave = path.join(
      diretorioAnterior,
      'storage',
      'secrets',
      'master.key'
    );

    garantirDiretorio(
      path.dirname(destinoChave)
    );

    fs.copyFileSync(
      chaveAtual,
      destinoChave
    );
  }

  return {
    diretorioAnterior,
    chaveExistia
  };
}

function aplicarArquivosRecuperados(
  diretorioExtraido
) {
  const paresDiretorios = [
    {
      origem: path.join(
        diretorioExtraido,
        'uploads',
        'templates'
      ),
      destino: DIRETORIO_TEMPLATES
    },
    {
      origem: path.join(
        diretorioExtraido,
        'uploads',
        'pfx'
      ),
      destino: DIRETORIO_PFX
    },
    {
      origem: path.join(
        diretorioExtraido,
        'uploads',
        'certificados'
      ),
      destino: DIRETORIO_CERTIFICADOS
    }
  ];

  for (const par of paresDiretorios) {
    limparDiretorio(par.destino);

    copiarConteudoDiretorio(
      par.origem,
      par.destino
    );
  }

  garantirDiretorio(
    DIRETORIO_SEGREDOS
  );

  const chaveAtual = path.join(
    DIRETORIO_SEGREDOS,
    'master.key'
  );

  const chaveBackup = path.join(
    diretorioExtraido,
    'storage',
    'secrets',
    'master.key'
  );

  if (fs.existsSync(chaveBackup)) {
    fs.copyFileSync(
      chaveBackup,
      chaveAtual
    );

    fs.chmodSync(
      chaveAtual,
      0o600
    );
  } else if (fs.existsSync(chaveAtual)) {
    fs.unlinkSync(chaveAtual);
  }
}

function restaurarArquivosAnteriores(
  copiaSeguranca
) {
  const paresDiretorios = [
    {
      origem: path.join(
        copiaSeguranca.diretorioAnterior,
        'uploads',
        'templates'
      ),
      destino: DIRETORIO_TEMPLATES
    },
    {
      origem: path.join(
        copiaSeguranca.diretorioAnterior,
        'uploads',
        'pfx'
      ),
      destino: DIRETORIO_PFX
    },
    {
      origem: path.join(
        copiaSeguranca.diretorioAnterior,
        'uploads',
        'certificados'
      ),
      destino: DIRETORIO_CERTIFICADOS
    }
  ];

  for (const par of paresDiretorios) {
    limparDiretorio(par.destino);

    copiarConteudoDiretorio(
      par.origem,
      par.destino
    );
  }

  garantirDiretorio(
    DIRETORIO_SEGREDOS
  );

  const chaveAtual = path.join(
    DIRETORIO_SEGREDOS,
    'master.key'
  );

  const chaveAnterior = path.join(
    copiaSeguranca.diretorioAnterior,
    'storage',
    'secrets',
    'master.key'
  );

  if (
    copiaSeguranca.chaveExistia &&
    fs.existsSync(chaveAnterior)
  ) {
    fs.copyFileSync(
      chaveAnterior,
      chaveAtual
    );

    fs.chmodSync(
      chaveAtual,
      0o600
    );
  } else if (fs.existsSync(chaveAtual)) {
    fs.unlinkSync(chaveAtual);
  }
}

function obterColunasTabela(
  banco,
  tabela
) {
  return db.prepare(
    `PRAGMA ${banco}.table_info("${tabela}")`
  )
    .all()
    .map(coluna => coluna.name);
}

function copiarTabelaDoBackup(
  tabela
) {
  const colunasAtuais = obterColunasTabela(
    'main',
    tabela
  );

  const colunasBackup = obterColunasTabela(
    'backup_restore',
    tabela
  );

  const colunasComuns =
    colunasAtuais.filter(
      coluna =>
        colunasBackup.includes(coluna)
    );

  if (colunasComuns.length === 0) {
    throw new Error(
      `Não existem colunas compatíveis para a tabela ${tabela}.`
    );
  }

  const listaColunas = colunasComuns
    .map(coluna => `"${coluna}"`)
    .join(', ');

  db.exec(`
    INSERT INTO main."${tabela}" (
      ${listaColunas}
    )
    SELECT
      ${listaColunas}
    FROM backup_restore."${tabela}"
  `);
}

function ajustarCaminhosRestaurados() {
  const responsaveis = db.prepare(`
    SELECT id, certificado_path
    FROM responsaveis
  `).all();

  const atualizarResponsavel = db.prepare(`
    UPDATE responsaveis
    SET certificado_path = ?
    WHERE id = ?
  `);

  for (const responsavel of responsaveis) {
    atualizarResponsavel.run(
      path.join(
        DIRETORIO_PFX,
        path.basename(
          responsavel.certificado_path
        )
      ),
      responsavel.id
    );
  }

  const templates = db.prepare(`
    SELECT id, imagem_path
    FROM templates_certificado
  `).all();

  const atualizarTemplate = db.prepare(`
    UPDATE templates_certificado
    SET imagem_path = ?
    WHERE id = ?
  `);

  for (const template of templates) {
    atualizarTemplate.run(
      path.join(
        DIRETORIO_TEMPLATES,
        path.basename(
          template.imagem_path
        )
      ),
      template.id
    );
  }

  const solicitacoes = db.prepare(`
    SELECT id, pdf_path
    FROM solicitacoes_certificado
    WHERE pdf_path IS NOT NULL
      AND TRIM(pdf_path) <> ''
  `).all();

  const atualizarSolicitacao = db.prepare(`
    UPDATE solicitacoes_certificado
    SET pdf_path = ?
    WHERE id = ?
  `);

  for (const solicitacao of solicitacoes) {
    atualizarSolicitacao.run(
      path.join(
        DIRETORIO_CERTIFICADOS,
        path.basename(
          solicitacao.pdf_path
        )
      ),
      solicitacao.id
    );
  }
}

function restaurarBancoDeDados(
  caminhoBancoBackup
) {
  db.prepare(`
    ATTACH DATABASE ?
    AS backup_restore
  `).run(caminhoBancoBackup);

  try {
    const executarRestauracao =
      db.transaction(() => {
        const ordemExclusao = [
          'solicitacoes_certificado',
          'alunos_treinamentos',
          'treinamentos',
          'campos_template',
          'templates_certificado',
          'responsaveis',
          'usuarios',
          'configuracao_sistema'
        ];

        for (const tabela of ordemExclusao) {
          db.exec(
            `DELETE FROM main."${tabela}"`
          );
        }

        for (
          const tabela of
          TABELAS_RESTAURACAO
        ) {
          copiarTabelaDoBackup(tabela);
        }

        db.prepare(`
          INSERT INTO configuracao_sistema (
            chave,
            valor,
            descricao
          )
          VALUES (
            'sistema_inicializado',
            '1',
            'Indica se a configuração inicial do sistema já foi concluída.'
          )
          ON CONFLICT(chave)
          DO UPDATE SET valor = '1'
        `).run();

        db.prepare(`
          DELETE FROM sqlite_sequence
          WHERE name IN (
            'usuarios',
            'responsaveis',
            'templates_certificado',
            'campos_template',
            'treinamentos',
            'alunos_treinamentos',
            'solicitacoes_certificado'
          )
        `).run();

        db.exec(`
          INSERT INTO sqlite_sequence (
            name,
            seq
          )
          SELECT
            name,
            seq
          FROM backup_restore.sqlite_sequence
          WHERE name IN (
            'usuarios',
            'responsaveis',
            'templates_certificado',
            'campos_template',
            'treinamentos',
            'alunos_treinamentos',
            'solicitacoes_certificado'
          )
        `);

        ajustarCaminhosRestaurados();

        const totalAdministradores =
          db.prepare(`
            SELECT COUNT(*) AS total
            FROM usuarios
            WHERE papel = 'admin'
              AND ativo = 1
          `).get().total;

        if (totalAdministradores < 1) {
          throw new Error(
            'O backup não possui um administrador ativo.'
          );
        }

        const errosRelacionamentos =
          db.prepare(
            'PRAGMA foreign_key_check'
          ).all();

        if (
          errosRelacionamentos.length > 0
        ) {
          throw new Error(
            'O backup possui relacionamentos inválidos no banco de dados.'
          );
        }
      });

    executarRestauracao();
  } finally {
    db.exec(
      'DETACH DATABASE backup_restore'
    );
  }
}


function restaurarBackup(
  diretorioExtraido,
  diretorioTrabalho
) {
  const caminhoBancoBackup = path.join(
    diretorioExtraido,
    'db',
    'certificados.db'
  );

  const copiaSeguranca =
    criarCopiaSegurancaArquivos(
      diretorioTrabalho
    );

  try {
    aplicarArquivosRecuperados(
      diretorioExtraido
    );

    restaurarBancoDeDados(
      caminhoBancoBackup
    );

    return {
      ok: true
    };
  } catch (erroOriginal) {
    try {
      restaurarArquivosAnteriores(
        copiaSeguranca
      );
    } catch (erroReversao) {
      console.error(
        'Falha crítica ao reverter os arquivos:',
        erroReversao
      );

      throw new Error(
        'A recuperação falhou e os arquivos anteriores não puderam ser completamente restaurados.'
      );
    }

    throw erroOriginal;
  }
}

module.exports = {
  restaurarBackup
};


