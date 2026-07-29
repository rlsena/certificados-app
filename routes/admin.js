const express = require('express');
const path = require('path');
const multer = require('multer');
const db = require('../db/database');
const { criptografar } = require('../services/criptoService');
const { autenticar, exigirPapel } = require('../middleware/auth');
const fs = require('fs');
const {
  registrarAtividade,
  obterCaminhoLog
} = require('../services/configAuditServices');
const {
  criarBackup,
  prepararRecuperacaoBackup,
  removerArquivosTemporarios
} = require('../services/backupService');
const bcrypt = require('bcryptjs');
const {
  restaurarBackup
} = require(
  '../services/restauracaoBackupService'
);
const {
  receberArquivoBackup
} = require(
  '../middleware/backupUpload'
);


const router = express.Router();
router.use(autenticar, exigirPapel('admin'));

// --- upload de arquivos ---
const uploadPfx = multer({
  storage: multer.diskStorage({
    destination: path.join(__dirname, '..', 'uploads', 'pfx'),
    filename: (req, file, cb) => cb(null, `${Date.now()}-${file.originalname}`),
  }),
  limits: { fileSize: 2 * 1024 * 1024 }, // 2MB é mais que suficiente pra um .pfx
});

const uploadImagem = multer({
  storage: multer.diskStorage({
    destination: path.join(__dirname, '..', 'uploads', 'templates'),
    filename: (req, file, cb) => cb(null, `${Date.now()}-${file.originalname}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
});

    

// =====================================================
// CONFIGURAÇÕES
// =====================================================

function confirmarSenhaAdministrador(
  usuarioId,
  senha
) {
  if (!senha) {
    return false;
  }

  const administrador = db.prepare(`
    SELECT
      senha_hash,
      papel,
      ativo
    FROM usuarios
    WHERE id = ?
  `).get(usuarioId);

  if (
    !administrador ||
    administrador.papel !== 'admin' ||
    !administrador.ativo
  ) {
    return false;
  }

  return bcrypt.compareSync(
    String(senha),
    administrador.senha_hash
  );
}

function limparDiretorioDeDados(caminhoDiretorio) {
  if (!fs.existsSync(caminhoDiretorio)) {
    return;
  }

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

router.post(
  '/configuracoes/restaurar-fabrica',
  (req, res) => {
    const senha = String(req.body.senha || '');

    if (
      !confirmarSenhaAdministrador(
        req.usuario.id,
        senha
      )
    ) {
      registrarAtividade({
        usuario: req.usuario,
        acao: 'RESTAURACAO_FABRICA',
        resultado: 'NEGADA',
        detalhes: 'Senha administrativa inválida.'
      });

      return res.status(403).json({
        erro: 'Senha administrativa incorreta.'
      });
    }

    try {
      registrarAtividade({
        usuario: req.usuario,
        acao: 'RESTAURACAO_FABRICA',
        resultado: 'INICIADA'
      });

      const restaurarBanco = db.transaction(() => {
        db.prepare(
          'DELETE FROM solicitacoes_certificado'
        ).run();

        db.prepare(
          'DELETE FROM alunos_treinamentos'
        ).run();

        db.prepare(
          'DELETE FROM campos_template'
        ).run();

        db.prepare(
          'DELETE FROM treinamentos'
        ).run();

        db.prepare(
          'DELETE FROM templates_certificado'
        ).run();

        db.prepare(
          'DELETE FROM responsaveis'
        ).run();

        db.prepare(
          'DELETE FROM usuarios'
        ).run();

        db.prepare(`
          UPDATE configuracao_sistema
          SET valor = '0'
          WHERE chave = 'sistema_inicializado'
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
      });

      restaurarBanco();

      const pastasParaLimpar = [
        path.join(
          __dirname,
          '..',
          'uploads',
          'pfx'
        ),
        path.join(
          __dirname,
          '..',
          'uploads',
          'templates'
        ),
        path.join(
          __dirname,
          '..',
          'uploads',
          'certificados'
        )
      ];

      for (const pasta of pastasParaLimpar) {
        limparDiretorioDeDados(pasta);
      }

const caminhoChaveMestra = path.join(
  __dirname,
  '..',
  'storage',
  'secrets',
  'master.key'
);

if (fs.existsSync(caminhoChaveMestra)) {
  fs.unlinkSync(caminhoChaveMestra);
}

      registrarAtividade({
        usuario: req.usuario,
        acao: 'RESTAURACAO_FABRICA',
        resultado: 'SUCESSO'
      });

      return res.json({
        ok: true,
        mensagem:
          'Sistema restaurado para o padrão de fábrica.'
      });
    } catch (erro) {
      console.error(
        'Erro durante a restauração de fábrica:',
        erro
      );

      try {
        registrarAtividade({
          usuario: req.usuario,
          acao: 'RESTAURACAO_FABRICA',
          resultado: 'FALHA',
          detalhes: erro.message
        });
      } catch (erroLog) {
        console.error(
          'Não foi possível registrar a falha:',
          erroLog
        );
      }

      return res.status(500).json({
        erro:
          'Não foi possível concluir a restauração do sistema.'
      });
    }
  }
);

router.post(
  '/configuracoes/backup',
  async (req, res, next) => {
    const senha = String(
      req.body.senha || ''
    );

    const fusoHorario = String(
      req.body.fuso_horario || 'UTC'
    ).slice(0, 100);

    if (
      !confirmarSenhaAdministrador(
        req.usuario.id,
        senha
      )
    ) {
      registrarAtividade({
        usuario: req.usuario,
        acao: 'CRIACAO_BACKUP',
        resultado: 'NEGADA',
        detalhes:
          'Senha administrativa inválida.'
      });

      return res.status(403).json({
        erro: 'Senha administrativa incorreta.'
      });
    }

    try {
      registrarAtividade({
        usuario: req.usuario,
        acao: 'CRIACAO_BACKUP',
        resultado: 'INICIADA'
      });

      const backup = await criarBackup({
        usuario: req.usuario,
        senha,
        fusoHorario
      });

      return res.download(
        backup.caminhoArquivo,
        backup.nomeArquivo,
        erro => {
          try {
            removerArquivosTemporarios(
              backup.diretorioTemporario
            );
          } catch (erroLimpeza) {
            console.error(
              'Erro ao limpar backup temporário:',
              erroLimpeza
            );
          }

          if (erro) {
            registrarAtividade({
              usuario: req.usuario,
              acao: 'CRIACAO_BACKUP',
              resultado: 'FALHA',
              detalhes: erro.message
            });

            if (!res.headersSent) {
              return next(erro);
            }

            console.error(
              'Falha durante o download do backup:',
              erro
            );

            return;
          }

          registrarAtividade({
            usuario: req.usuario,
            acao: 'CRIACAO_BACKUP',
            resultado: 'SUCESSO',
            detalhes:
              `Arquivo: ${backup.nomeArquivo}`
          });
        }
      );
    } catch (erro) {
      console.error(
        'Erro ao criar backup:',
        erro
      );

      try {
        registrarAtividade({
          usuario: req.usuario,
          acao: 'CRIACAO_BACKUP',
          resultado: 'FALHA',
          detalhes: erro.message
        });
      } catch (erroLog) {
        console.error(
          'Não foi possível registrar a falha:',
          erroLog
        );
      }

      return res.status(500).json({
        erro:
          'Não foi possível criar o backup.'
      });
    }
  }
);

router.post(
  '/configuracoes/backup/validar',
  receberArquivoBackup,
  async (req, res) => {
    let recuperacao = null;

    try {
      if (!req.file) {
        return res.status(400).json({
          erro:
            'Selecione um arquivo de backup.'
        });
      }

      const senha = String(
        req.body.senha || ''
      );

      if (!senha) {
        return res.status(400).json({
          erro:
            'Informe a senha utilizada na criação do backup.'
        });
      }

      recuperacao =
        await prepararRecuperacaoBackup({
          caminhoArquivo: req.file.path,
          senha
        });

      registrarAtividade({
        usuario: req.usuario,
        acao: 'VALIDACAO_BACKUP',
        resultado: 'SUCESSO',
        detalhes:
          `Backup criado por: ${
            recuperacao.manifesto
              ?.criado_por
              ?.nome || 'desconhecido'
          }`
      });

      return res.json({
        ok: true,
        mensagem:
          'O arquivo de backup foi validado com sucesso.',
        backup: {
          criado_em:
            recuperacao.manifesto.criado_em,
          criado_por:
            recuperacao.manifesto.criado_por
        }
      });
    } catch (erro) {
      console.error(
        'Erro ao validar backup:',
        erro
      );

      try {
        registrarAtividade({
          usuario: req.usuario,
          acao: 'VALIDACAO_BACKUP',
          resultado: 'FALHA',
          detalhes: erro.message
        });
      } catch (erroLog) {
        console.error(
          'Não foi possível registrar a falha:',
          erroLog
        );
      }

      const mensagemPermitida =
        /^(Senha incorreta|O arquivo|O backup|A versão|A chave)/.test(
          erro.message
        );

      return res.status(400).json({
        erro: mensagemPermitida
          ? erro.message
          : 'Não foi possível validar o arquivo de backup.'
      });
    } finally {
      if (recuperacao?.diretorioTemporario) {
        try {
          removerArquivosTemporarios(
            recuperacao.diretorioTemporario
          );
        } catch (erroLimpeza) {
          console.error(
            'Erro ao limpar recuperação temporária:',
            erroLimpeza
          );
        }
      }

      if (
        req.file?.path &&
        fs.existsSync(req.file.path)
      ) {
        try {
          fs.unlinkSync(req.file.path);
        } catch (erroArquivo) {
          console.error(
            'Erro ao remover upload temporário:',
            erroArquivo
          );
        }
      }
    }
  }
);

router.post(
  '/configuracoes/backup/restaurar',
  receberArquivoBackup,
  async (req, res) => {
    let recuperacao = null;
    let restauracaoIniciada = false;

    try {
      if (!req.file) {
        return res.status(400).json({
          erro:
            'Selecione um arquivo de backup.'
        });
      }

      const senha = String(
        req.body.senha || ''
      );

      if (!senha) {
        return res.status(400).json({
          erro:
            'Informe a senha utilizada na criação do backup.'
        });
      }

      recuperacao =
        await prepararRecuperacaoBackup({
          caminhoArquivo: req.file.path,
          senha
        });

      registrarAtividade({
        usuario: req.usuario,
        acao: 'RECUPERACAO_BACKUP',
        resultado: 'INICIADA',
        detalhes:
          `Backup criado por: ${
            recuperacao.manifesto
              ?.criado_por
              ?.nome || 'desconhecido'
          }`
      });

      restauracaoIniciada = true;

      restaurarBackup(
        recuperacao.diretorioExtraido,
        recuperacao.diretorioTemporario
      );

      registrarAtividade({
        usuario: req.usuario,
        acao: 'RECUPERACAO_BACKUP',
        resultado: 'SUCESSO'
      });

      return res.json({
        ok: true,
        mensagem:
          'Backup recuperado com sucesso. Faça login novamente.'
      });
    } catch (erro) {
      const erroEsperadoValidacao =
  !restauracaoIniciada &&
  /^(Senha incorreta|O arquivo|O backup|A versão|A chave)/.test(
    erro.message
  );

if (!erroEsperadoValidacao) {
  console.error(
    'Erro ao recuperar backup:',
    erro
  );
}

      try {
        registrarAtividade({
          usuario: req.usuario,
          acao: 'RECUPERACAO_BACKUP',
          resultado: 'FALHA',
          detalhes: erro.message
        });
      } catch (erroLog) {
        console.error(
          'Não foi possível registrar a falha:',
          erroLog
        );
      }

      if (!restauracaoIniciada) {
        return res.status(400).json({
  	erro: erroEsperadoValidacao
    	? erro.message
    	: 'Não foi possível validar o arquivo de backup.'
	});	
      }

      return res.status(500).json({
        erro:
          'Não foi possível concluir a recuperação. Os dados anteriores foram preservados.'
      });
    } finally {
      if (recuperacao?.diretorioTemporario) {
        try {
          removerArquivosTemporarios(
            recuperacao.diretorioTemporario
          );
        } catch (erroLimpeza) {
          console.error(
            'Erro ao limpar recuperação temporária:',
            erroLimpeza
          );
        }
      }

      if (
        req.file?.path &&
        fs.existsSync(req.file.path)
      ) {
        try {
          fs.unlinkSync(req.file.path);
        } catch (erroArquivo) {
          console.error(
            'Erro ao remover upload temporário:',
            erroArquivo
          );
        }
      }
    }
  }
);

router.get('/configuracoes/log', (req, res, next) => {
  try {
    const caminhoLog = obterCaminhoLog();

    res.download(
      caminhoLog,
      'config.log',
      erro => {
        if (erro) {
          try {
            registrarAtividade({
              usuario: req.usuario,
              acao: 'DOWNLOAD_LOG',
              resultado: 'FALHA',
              detalhes: erro.message
            });
          } catch (erroLog) {
            console.error(
              'Não foi possível registrar a falha no log:',
              erroLog
            );
          }

          if (!res.headersSent) {
            return next(erro);
          }

          console.error(
            'Falha durante o download do log:',
            erro
          );

          return;
        }

        registrarAtividade({
          usuario: req.usuario,
          acao: 'DOWNLOAD_LOG',
          resultado: 'SUCESSO'
        });
      }
    );
  } catch (erro) {
    console.error(
      'Não foi possível preparar o log para download:',
      erro
    );

    return res.status(500).json({
      erro: 'Não foi possível baixar o log de atividades.'
    });
  }
});

// =====================================================
// RESPONSÁVEIS
// =====================================================

router.get('/responsaveis', (req, res) => {
  const responsaveis = db
    .prepare('SELECT id, nome, cpf, email, ativo, criado_em FROM responsaveis ORDER BY nome')
    .all();
  res.json(responsaveis);
});

router.post('/responsaveis', uploadPfx.single('certificado'), async (req, res) => {
  const { nome, cpf, email, senha_certificado } = req.body;

  if (!nome || !cpf || !senha_certificado || !req.file) {
    return res.status(400).json({ erro: 'Preencha nome, cpf, a senha do certificado e envie o arquivo .pfx.' });
  }

const cpfNormalizado = String(cpf).replace(/\D/g, '');

if (!cpfValido(cpfNormalizado)) {
  try {
    if (req.file?.path && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
  } catch (erroArquivo) {
    console.error(
      'Não foi possível remover o certificado enviado com CPF inválido:',
      erroArquivo
    );
  }

  return res.status(400).json({
    erro: 'Informe um CPF válido.'
  });
}

  const senhaCriptografada = await criptografar(senha_certificado);

  const info = db
    .prepare(
      `INSERT INTO responsaveis (nome, cpf, email, certificado_path, certificado_senha_cripto, ativo)
       VALUES (?, ?, ?, ?, ?, 1)`
    )
   .run(
  nome,
  cpfNormalizado,
  email || null,
  req.file.path,
  senhaCriptografada
);

  res.status(201).json({ id: info.lastInsertRowid });
});

router.put(
  '/responsaveis/:id',
  uploadPfx.single('certificado'),
  async (req, res) => {
    try {
      const responsavelId = Number(req.params.id);

      if (!Number.isInteger(responsavelId) || responsavelId <= 0) {
        return res.status(400).json({
          erro: 'Responsável inválido.'
        });
      }

      const responsavelAtual = db
        .prepare(
          `
            SELECT
              id,
              nome,
              cpf,
              email,
              certificado_path,
              certificado_senha_cripto
            FROM responsaveis
            WHERE id = ?
          `
        )
        .get(responsavelId);

      if (!responsavelAtual) {
        return res.status(404).json({
          erro: 'Responsável não encontrado.'
        });
      }

      const {
        nome,
        cpf,
        email,
        senha_certificado
      } = req.body;

const cpfNormalizado = String(
  cpf !== undefined
    ? cpf
    : responsavelAtual.cpf
).replace(/\D/g, '');

if (!cpfValido(cpfNormalizado)) {
  try {
    if (req.file?.path && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
  } catch (erroArquivo) {
    console.error(
      'Não foi possível remover o certificado enviado com CPF inválido:',
      erroArquivo
    );
  }

  return res.status(400).json({
    erro: 'Informe um CPF válido.'
  });
}

      if (req.file && !senha_certificado) {
        return res.status(400).json({
          erro: 'Informe a senha do novo certificado.'
        });
      }

      let senhaCriptografada =
        responsavelAtual.certificado_senha_cripto;

      if (senha_certificado) {
        senhaCriptografada = await criptografar(
          senha_certificado
        );
      }

      const certificadoPath = req.file
        ? req.file.path
        : responsavelAtual.certificado_path;


db.prepare(
  `
    UPDATE responsaveis
    SET
      nome = ?,
      cpf = ?,
      email = ?,
      certificado_path = ?,
      certificado_senha_cripto = ?
    WHERE id = ?
  `
).run(
  nome || responsavelAtual.nome,
  cpfNormalizado,
  email !== undefined
    ? email || null
    : responsavelAtual.email,
  certificadoPath,
  senhaCriptografada,
  responsavelId
);

if (
  req.file &&
  responsavelAtual.certificado_path &&
  responsavelAtual.certificado_path !== req.file.path
) {
  try {
    if (fs.existsSync(responsavelAtual.certificado_path)) {
      fs.unlinkSync(responsavelAtual.certificado_path);
    }
  } catch (erroArquivo) {
    console.error(
      'Responsável atualizado, mas não foi possível remover o certificado antigo:',
      erroArquivo
    );
  }
}

return res.json({
  ok: true,
  mensagem: 'Responsável atualizado com sucesso.'
});



    } catch (erro) {
      console.error(
        'Erro ao atualizar responsável:',
        erro
      );

      return res.status(500).json({
        erro: 'Não foi possível atualizar o responsável.'
      });
    }
  }
);


router.put('/responsaveis/:id/ativo', (req, res) => {
  const { ativo } = req.body;
  db.prepare('UPDATE responsaveis SET ativo = ? WHERE id = ?').run(ativo ? 1 : 0, req.params.id);
  res.json({ ok: true });
});


router.delete('/responsaveis/:id', (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({
      erro: 'ID de responsável inválido.'
    });
  }

  const responsavel = db.prepare(`
    SELECT
      id,
      nome,
      certificado_path
    FROM responsaveis
    WHERE id = ?
  `).get(id);

  if (!responsavel) {
    return res.status(404).json({
      erro: 'Responsável não encontrado.'
    });
  }

  const resultadoVinculos = db.prepare(`
    SELECT COUNT(*) AS total
    FROM treinamentos
    WHERE responsavel_id = ?
  `).get(id);

  if (resultadoVinculos.total > 0) {
    return res.status(409).json({
      erro: 'Este responsável está vinculado a um ou mais treinamentos. Remova o vínculo antes de excluí-lo.'
    });
  }

  db.prepare(`
    DELETE FROM responsaveis
    WHERE id = ?
  `).run(id);

  if (responsavel.certificado_path) {
    try {
      if (fs.existsSync(responsavel.certificado_path)) {
        fs.unlinkSync(responsavel.certificado_path);
      }
    } catch (erroArquivo) {
      console.error(
        'Responsável excluído, mas não foi possível remover o certificado:',
        erroArquivo
      );
    }
  }

  return res.status(204).end();
});


// =====================================================
// TEMPLATES DE CERTIFICADO
// =====================================================

router.get('/templates', (req, res) => {
  const templates = db.prepare('SELECT * FROM templates_certificado ORDER BY criado_em DESC').all();
  const camposStmt = db.prepare('SELECT * FROM campos_template WHERE template_id = ?');
  for (const t of templates) t.campos = camposStmt.all(t.id);
  res.json(templates);
});

// Cria o template com a imagem; os campos podem ser enviados juntos como JSON
// no campo "campos" do form-data, ou configurados depois via PUT /templates/:id/campos

router.post('/templates', uploadImagem.single('imagem'), (req, res) => {
  const { nome, largura_px, altura_px } = req.body;

  if (!nome || !largura_px || !altura_px || !req.file) {
    return res.status(400).json({
      erro: 'Preencha nome, largura, altura e envie a imagem do template.'
    });
  }

  const templateExistente = db
    .prepare(
      `SELECT id, imagem_path
       FROM templates_certificado
       ORDER BY id ASC
       LIMIT 1`
    )
    .get();

  let templateId;
  let imagemAnterior = null;

  const salvarTemplate = db.transaction(() => {
    if (templateExistente) {
      templateId = templateExistente.id;
      imagemAnterior = templateExistente.imagem_path;

      db.prepare(
        `UPDATE templates_certificado
         SET nome = ?,
             imagem_path = ?,
             largura_px = ?,
             altura_px = ?,
             ativo = 1
         WHERE id = ?`
      ).run(
        nome,
        req.file.path,
        Number(largura_px),
        Number(altura_px),
        templateId
      );

      db.prepare(
        'DELETE FROM campos_template WHERE template_id = ?'
      ).run(templateId);
    } else {
      const info = db.prepare(
        `INSERT INTO templates_certificado (
          nome,
          imagem_path,
          largura_px,
          altura_px,
          ativo
        )
        VALUES (?, ?, ?, ?, 1)`
      ).run(
        nome,
        req.file.path,
        Number(largura_px),
        Number(altura_px)
      );

      templateId = info.lastInsertRowid;
    }

    if (req.body.campos) {
      const campos = JSON.parse(req.body.campos);
      salvarCampos(templateId, campos);
    }
  });

  try {
    salvarTemplate();

    if (
      imagemAnterior &&
      imagemAnterior !== req.file.path &&
      fs.existsSync(imagemAnterior)
    ) {
      fs.unlinkSync(imagemAnterior);
    }

    res.status(templateExistente ? 200 : 201).json({
      id: templateId,
      substituido: Boolean(templateExistente)
    });
  } catch (erro) {
    if (req.file?.path && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }

    console.error('Erro ao salvar template:', erro);

    res.status(500).json({
      erro: 'Não foi possível salvar o template.'
    });
  }
});


// Substitui a lista de campos de um template (posição de cada dado no certificado)
router.put('/templates/:id/campos', (req, res) => {
  const { campos } = req.body; // [{ chave, x, y, tamanho_fonte, alinhamento, cor }, ...]
  if (!Array.isArray(campos)) {
    return res.status(400).json({ erro: 'Envie "campos" como uma lista.' });
  }
  salvarCampos(req.params.id, campos);
  res.json({ ok: true });
});

function salvarCampos(templateId, campos) {
  const apagar = db.prepare('DELETE FROM campos_template WHERE template_id = ?');

const inserir = db.prepare(
  `INSERT INTO campos_template (
      template_id,
      chave,
      x,
      y,
      tamanho_fonte,
      alinhamento,
      cor,
      visivel,
      fonte,
      negrito,
      italico,
      largura_maxima
   )
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
);

  const transacao = db.transaction((lista) => {
    apagar.run(templateId);
    for (const c of lista) {
     	 inserir.run(
 	 templateId,
 	 c.chave,
 	 c.x,
 	 c.y,
 	 c.tamanho_fonte || 24,
 	 c.alinhamento || 'center',
 	 c.cor || '#000000',
 	 c.visivel !== undefined ? c.visivel : 1,
 	 c.fonte || 'Helvetica',
 	 c.negrito ? 1 : 0,
 	 c.italico ? 1 : 0,
 	 c.largura_maxima || null
	);
    }
  });
  transacao(campos);
}

// =====================================================
// TREINAMENTOS
// =====================================================

router.get('/treinamentos', (req, res) => {
  const treinamentos = db
    .prepare(
      `SELECT t.*, r.nome AS responsavel_nome, tc.nome AS template_nome
       FROM treinamentos t
       JOIN responsaveis r ON r.id = t.responsavel_id
       LEFT JOIN templates_certificado tc ON tc.id = t.template_id
       ORDER BY t.criado_em DESC`
    )
    .all();
  res.json(treinamentos);
});


router.post('/treinamentos', (req, res) => {
  const {
    titulo,
    subtitulo,
    carga_horaria,
    responsavel_id,
    template_id
  } = req.body;

  if (
    !titulo ||
    !carga_horaria ||
    !responsavel_id ||
    !template_id
  ) {
    return res.status(400).json({
      erro: 'Preencha título, carga horária, responsável e template.'
    });
  }

  const info = db.prepare(`
    INSERT INTO treinamentos (
      titulo,
      subtitulo,
      carga_horaria,
      responsavel_id,
      template_id,
      ativo
    )
    VALUES (?, ?, ?, ?, ?, 1)
  `).run(
    titulo,
    subtitulo || null,
    carga_horaria,
    responsavel_id,
    template_id
  );

  return res.status(201).json({
    id: info.lastInsertRowid
  });
});

// Lista alunos ativos para associação de treinamentos
router.get('/certificados/alunos', (req, res) => {
  const busca = String(req.query.busca || '').trim();

  const alunos = db.prepare(`
    SELECT
      id,
      nome,
      cpf,
      email
    FROM usuarios
    WHERE papel = 'aluno'
      AND ativo = 1
      AND nome LIKE ? COLLATE NOCASE
    ORDER BY nome COLLATE NOCASE
  `).all(`%${busca}%`);

  return res.json(alunos);
});

// Lista os treinamentos e as associações de um aluno
router.get('/certificados/alunos/:id/treinamentos', (req, res) => {
  const alunoId = Number(req.params.id);

  if (!Number.isSafeInteger(alunoId) || alunoId < 1) {
    return res.status(400).json({
      erro: 'ID de aluno inválido.'
    });
  }

  const aluno = db.prepare(`
    SELECT id
    FROM usuarios
    WHERE id = ?
      AND papel = 'aluno'
      AND ativo = 1
  `).get(alunoId);

  if (!aluno) {
    return res.status(404).json({
      erro: 'Aluno ativo não encontrado.'
    });
  }

  const treinamentos = db.prepare(`
    SELECT
      t.id,
      t.titulo,
      t.subtitulo,
      t.carga_horaria,
      CASE
        WHEN at.id IS NULL THEN 0
        ELSE 1
      END AS associado
    FROM treinamentos t
    LEFT JOIN alunos_treinamentos at
      ON at.treinamento_id = t.id
      AND at.usuario_id = ?
    WHERE t.ativo = 1
    ORDER BY t.titulo COLLATE NOCASE
  `).all(alunoId);

  return res.json(treinamentos);
});

// Salva os treinamentos associados a um aluno
router.put('/certificados/alunos/:id/treinamentos', (req, res) => {
  const alunoId = Number(req.params.id);
  const treinamentoIds = req.body.treinamento_ids;

  if (!Number.isSafeInteger(alunoId) || alunoId < 1) {
    return res.status(400).json({
      erro: 'ID de aluno inválido.'
    });
  }

  if (!Array.isArray(treinamentoIds)) {
    return res.status(400).json({
      erro: 'Informe a lista de treinamentos.'
    });
  }

  const aluno = db.prepare(`
    SELECT id
    FROM usuarios
    WHERE id = ?
      AND papel = 'aluno'
      AND ativo = 1
  `).get(alunoId);

  if (!aluno) {
    return res.status(404).json({
      erro: 'Aluno ativo não encontrado.'
    });
  }

  const idsUnicos = [
    ...new Set(
      treinamentoIds.map(Number)
    )
  ];

  const possuiIdInvalido = idsUnicos.some(
    id => !Number.isSafeInteger(id) || id < 1
  );

  if (possuiIdInvalido) {
    return res.status(400).json({
      erro: 'A lista contém um treinamento inválido.'
    });
  }

  if (idsUnicos.length > 0) {
    const marcadores = idsUnicos.map(() => '?').join(',');

    const totalTreinamentos = db.prepare(`
      SELECT COUNT(*) AS total
      FROM treinamentos
      WHERE ativo = 1
        AND id IN (${marcadores})
    `).get(...idsUnicos).total;

    if (totalTreinamentos !== idsUnicos.length) {
      return res.status(400).json({
        erro: 'Um ou mais treinamentos não existem ou estão inativos.'
      });
    }
  }

  const salvarAssociacoes = db.transaction(() => {
    db.prepare(`
      DELETE FROM alunos_treinamentos
      WHERE usuario_id = ?
    `).run(alunoId);

    const inserir = db.prepare(`
      INSERT INTO alunos_treinamentos (
        usuario_id,
        treinamento_id
      )
      VALUES (?, ?)
    `);

    for (const treinamentoId of idsUnicos) {
      inserir.run(alunoId, treinamentoId);
    }
  });

  salvarAssociacoes();

  return res.json({
    ok: true,
    mensagem: 'Treinamentos do aluno atualizados com sucesso.'
  });
});

// Lista de todas as solicitações, útil pra auditoria/acompanhamento
router.get('/solicitacoes', (req, res) => {
  const solicitacoes = db
    .prepare(
      `SELECT s.*, u.nome AS aluno_nome, t.titulo AS treinamento_titulo
       FROM solicitacoes_certificado s
       JOIN usuarios u ON u.id = s.usuario_id
       JOIN treinamentos t ON t.id = s.treinamento_id
       ORDER BY s.criado_em DESC`
    )
    .all();
  res.json(solicitacoes);
});


// =====================================================
// USUÁRIOS
// =====================================================

function cpfValido(valor) {
  const cpf = String(valor || '').replace(/\D/g, '');

  if (cpf.length !== 11) {
    return false;
  }

  // Rejeita sequências como 00000000000 e 11111111111.
  if (/^(\d)\1{10}$/.test(cpf)) {
    return false;
  }

  const calcularDigito = quantidade => {
    let soma = 0;

    for (let i = 0; i < quantidade; i++) {
      soma += Number(cpf[i]) * (quantidade + 1 - i);
    }

    const resto = (soma * 10) % 11;

    return resto === 10 ? 0 : resto;
  };

  const primeiroDigito = calcularDigito(9);
  const segundoDigito = calcularDigito(10);

  return (
    primeiroDigito === Number(cpf[9]) &&
    segundoDigito === Number(cpf[10])
  );
}

function cnpjValido(valor) {
  const cnpj = String(valor || '').replace(/\D/g, '');

  if (cnpj.length !== 14) {
    return false;
  }

  // Rejeita sequências como 00000000000000.
  if (/^(\d)\1{13}$/.test(cnpj)) {
    return false;
  }

  const calcularDigito = base => {
    let peso = base.length - 7;
    let soma = 0;

    for (const numero of base) {
      soma += Number(numero) * peso--;

      if (peso < 2) {
        peso = 9;
      }
    }

    const resto = soma % 11;

    return resto < 2
      ? 0
      : 11 - resto;
  };

  const baseInicial = cnpj.slice(0, 12);
  const primeiroDigito = calcularDigito(baseInicial);

  const baseComPrimeiroDigito =
    baseInicial + primeiroDigito;

  const segundoDigito = calcularDigito(
    baseComPrimeiroDigito
  );

  return cnpj === (
    baseInicial +
    primeiroDigito +
    segundoDigito
  );
}

function normalizarUsuario(body) {
  return {
    nome: String(body.nome || '').trim().replace(/\s+/g, ' '),
    cpf: String(body.cpf || '').replace(/\D/g, ''),
    email: String(body.email || '').trim().toLowerCase(),
    empresa: String(body.empresa || '').trim().replace(/\s+/g, ' '),
    cnpj: String(body.cnpj || '').replace(/\D/g, ''),
    cargo: String(body.cargo || '').trim().replace(/\s+/g, ' '),
    papel: String(body.papel || '').trim().toLowerCase(),
    senha: String(body.senha || ''),
    ativo: body.ativo === undefined ? 1 : (body.ativo ? 1 : 0),
  };
}

function validarUsuario(dados, senhaObrigatoria) {
  if (dados.nome.length < 3 || dados.nome.length > 120) return 'O nome deve ter entre 3 e 120 caracteres.';
  if (!cpfValido(dados.cpf)) {return 'Informe um CPF válido.';}
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dados.email) || dados.email.length > 254) return 'Informe um email válido.';
  if (!['admin', 'aluno'].includes(dados.papel)) return 'O perfil deve ser admin ou aluno.';
  if (dados.papel === 'aluno') {
  if (
    dados.empresa.length < 2 ||
    dados.empresa.length > 150
  ) {
    return 'Informe a empresa do aluno.';
  }

  if (!cnpjValido(dados.cnpj)) {
    return 'Informe um CNPJ válido.';
  }

  if (
    dados.cargo.length < 2 ||
    dados.cargo.length > 120
  ) {
    return 'Informe o cargo do aluno.';
  }
}

if (
  dados.papel === 'admin' &&
  dados.cnpj &&
  !cnpjValido(dados.cnpj)
) {
  return 'Informe um CNPJ válido ou deixe o campo vazio.';
}
  if ((senhaObrigatoria || dados.senha) && (dados.senha.length < 10 || dados.senha.length > 128)) {
    return 'A senha deve ter entre 10 e 128 caracteres.';
  }
  return null;
}

function erroUnicidade(error, res) {
  if (String(error.message).includes('usuarios.email')) {
    return res.status(409).json({ erro: 'Já existe um usuário com esse email.' });
  }
  if (String(error.message).includes('usuarios.cpf')) {
    return res.status(409).json({ erro: 'Já existe um usuário com esse CPF.' });
  }
  throw error;
}

router.get('/usuarios', (req, res) => {
  const usuarios = db.prepare(
  `SELECT
   id,
   nome,
   cpf,
   email,
   empresa,
   cnpj,
   cargo,
   papel,
   ativo,
   criado_em,
   atualizado_em
 FROM usuarios
 ORDER BY nome COLLATE NOCASE`   
  ).all();
  res.json(usuarios);
});

router.post('/usuarios', (req, res) => {
  const dados = normalizarUsuario(req.body);
  const erro = validarUsuario(dados, true);
  if (erro) return res.status(400).json({ erro });

  try {
    const senhaHash = bcrypt.hashSync(dados.senha, 12);
  

  const info = db.prepare(`
  INSERT INTO usuarios (
    nome,
    cpf,
    email,
    empresa,
    cnpj,
    cargo,
    senha_hash,
    papel,
    ativo
  )
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`).run(
  dados.nome,
  dados.cpf,
  dados.email,
  dados.empresa || null,
  dados.cnpj || null,
  dados.cargo || null,
  senhaHash,
  dados.papel,
  dados.ativo
);


    res.status(201).json({ id: info.lastInsertRowid });
  } catch (error) {
    return erroUnicidade(error, res);
  }
});

router.put('/usuarios/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ erro: 'ID inválido.' });

  const atual = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(id);
  if (!atual) return res.status(404).json({ erro: 'Usuário não encontrado.' });

  const dados = normalizarUsuario(req.body);
  const erro = validarUsuario(dados, false);
  if (erro) return res.status(400).json({ erro });

  const removendoPrivilegioAdmin = atual.papel === 'admin' && (dados.papel !== 'admin' || !dados.ativo);
  if (removendoPrivilegioAdmin) {
    const totalAdminsAtivos = db.prepare("SELECT COUNT(*) AS total FROM usuarios WHERE papel = 'admin' AND ativo = 1").get().total;
    if (totalAdminsAtivos <= 1) {
      return res.status(409).json({ erro: 'Não é possível remover ou desativar o último administrador ativo.' });
    }
  }

  try {
    const executar = db.transaction(() => {
    db.prepare(`
  UPDATE usuarios
  SET
    nome = ?,
    cpf = ?,
    email = ?,
    empresa = ?,
    cnpj = ?,
    cargo = ?,
    papel = ?,
    ativo = ?,
    atualizado_em = CURRENT_TIMESTAMP
  WHERE id = ?
`).run(
  dados.nome,
  dados.cpf,
  dados.email,
  dados.empresa || null,
  dados.cnpj || null,
  dados.cargo || null,
  dados.papel,
  dados.ativo,
  id
);

      if (dados.senha) {
        const senhaHash = bcrypt.hashSync(dados.senha, 12);
        db.prepare('UPDATE usuarios SET senha_hash = ? WHERE id = ?').run(senhaHash, id);
      }
    });
    executar();
    res.json({ ok: true });
  } catch (error) {
    return erroUnicidade(error, res);
  }
});

router.delete('/usuarios/:id', (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({
      erro: 'ID de usuário inválido.'
    });
  }

  if (id === req.usuario.id) {
    return res.status(409).json({
      erro: 'Você não pode excluir o próprio usuário.'
    });
  }

  const usuario = db.prepare(`
    SELECT id, papel, ativo
    FROM usuarios
    WHERE id = ?
  `).get(id);

  if (!usuario) {
    return res.status(404).json({
      erro: 'Usuário não encontrado.'
    });
  }

  if (usuario.papel === 'admin' && usuario.ativo) {
    const resultado = db.prepare(`
      SELECT COUNT(*) AS total
      FROM usuarios
      WHERE papel = 'admin'
        AND ativo = 1
    `).get();

    const totalAdminsAtivos = resultado.total;

    if (totalAdminsAtivos <= 1) {
      return res.status(409).json({
        erro: 'Não é possível excluir o último administrador ativo do sistema.'
      });
    }
  }

  const resultadoVinculos = db.prepare(`
    SELECT COUNT(*) AS total
    FROM solicitacoes_certificado
    WHERE usuario_id = ?
  `).get(id);

  const vinculados = resultadoVinculos.total;

  if (vinculados > 0) {
    return res.status(409).json({
      erro: 'Este usuário possui certificados vinculados e não pode ser excluído.'
    });
  }

  db.prepare(`
    DELETE FROM usuarios
    WHERE id = ?
  `).run(id);

  return res.status(204).end();
});

module.exports = router;
