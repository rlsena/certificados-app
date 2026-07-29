const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db/database');
const fs = require('fs');

const {
  receberArquivoBackup
} = require(
  '../middleware/backupUpload'
);

const {
  prepararRecuperacaoBackup,
  removerArquivosTemporarios
} = require(
  '../services/backupService'
);

const {
  restaurarBackup
} = require(
  '../services/restauracaoBackupService'
);

const {
  registrarAtividade
} = require(
  '../services/configAuditServices'
);


const router = express.Router();

function exigirSistemaNaoInicializado(
  req,
  res,
  next
) {
  const configuracao = db.prepare(`
    SELECT valor
    FROM configuracao_sistema
    WHERE chave = 'sistema_inicializado'
  `).get();

  const totalUsuarios = db.prepare(`
    SELECT COUNT(*) AS total
    FROM usuarios
  `).get().total;

  if (
    !configuracao ||
    configuracao.valor !== '0' ||
    totalUsuarios > 0
  ) {
    return res.status(403).json({
      erro:
        'A recuperação inicial não está disponível porque o sistema já está configurado.'
    });
  }

  next();
}

function gerarToken(usuario) {
  return jwt.sign(
    { id: usuario.id },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '8h' }
  );
}


router.post(
  '/recuperar-backup',
  exigirSistemaNaoInicializado,
  receberArquivoBackup,
  async (req, res) => {
    let recuperacao = null;
    let restauracaoIniciada = false;

    const usuarioLog = {
      id: 'sistema',
      nome: 'Recuperação inicial'
    };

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
        usuario: usuarioLog,
        acao: 'RECUPERACAO_INICIAL_BACKUP',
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
        usuario: usuarioLog,
        acao: 'RECUPERACAO_INICIAL_BACKUP',
        resultado: 'SUCESSO'
      });

      return res.json({
        ok: true,
        mensagem:
          'Backup recuperado com sucesso. Entre com um usuário presente no backup.'
      });
    } catch (erro) {
      const erroEsperadoValidacao =
        !restauracaoIniciada &&
        /^(Senha incorreta|O arquivo|O backup|A versão|A chave)/.test(
          erro.message
        );

      if (!erroEsperadoValidacao) {
        console.error(
          'Erro na recuperação inicial:',
          erro
        );
      }

      try {
        registrarAtividade({
          usuario: usuarioLog,
          acao: 'RECUPERACAO_INICIAL_BACKUP',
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
          'Não foi possível concluir a recuperação do backup.'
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

// O cadastro público foi desativado. Contas são criadas somente por administradores.
router.post('/registrar', (req, res) => {
  return res.status(403).json({ erro: 'O cadastro público está desativado. Solicite acesso a um administrador.' });
});

router.get('/status-inicializacao', (req, res) => {
  const configuracao = db.prepare(`
    SELECT valor
    FROM configuracao_sistema
    WHERE chave = 'sistema_inicializado'
  `).get();

  if (!configuracao) {
    return res.status(500).json({
      erro: 'Configuração de inicialização não encontrada.'
    });
  }

  res.json({
    sistemaInicializado: configuracao.valor === '1'
  });
});

router.post('/inicializar', (req, res) => {
  const nome = String(req.body.nome || '').trim();
  const cpf = String(req.body.cpf || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const senha = String(req.body.senha || '');
  const confirmarSenha = String(req.body.confirmarSenha || '');

  if (!nome || !cpf || !email || !senha || !confirmarSenha) {
    return res.status(400).json({ erro: 'Preencha todos os campos.' });
  }

  if (senha !== confirmarSenha) {
    return res.status(400).json({ erro: 'As senhas não coincidem.' });
  }

  if (senha.length < 10) {
    return res.status(400).json({
      erro: 'A senha deve possuir pelo menos 10 caracteres.'
    });
  }

  const inicializarSistema = db.transaction(() => {
    const configuracao = db.prepare(`
      SELECT valor
      FROM configuracao_sistema
      WHERE chave = 'sistema_inicializado'
    `).get();

    if (!configuracao || configuracao.valor !== '0') {
      throw new Error('SISTEMA_JA_INICIALIZADO');
    }

    const totalUsuarios = db.prepare(`
      SELECT COUNT(*) AS total
      FROM usuarios
    `).get();

    if (totalUsuarios.total > 0) {
      throw new Error('USUARIOS_EXISTENTES');
    }

    const senhaHash = bcrypt.hashSync(senha, 12);

    db.prepare(`
      INSERT INTO usuarios (
        nome,
        cpf,
        email,
        senha_hash,
        papel,
        ativo,
        trocar_senha
      )
      VALUES (?, ?, ?, ?, 'admin', 1, 0)
    `).run(nome, cpf, email, senhaHash);

    db.prepare(`
      UPDATE configuracao_sistema
      SET valor = '1'
      WHERE chave = 'sistema_inicializado'
    `).run();
  });

  try {
    inicializarSistema();

    return res.status(201).json({
      mensagem: 'Sistema inicializado com sucesso.'
    });
  } catch (e) {
    if (e.message === 'SISTEMA_JA_INICIALIZADO') {
      return res.status(403).json({
        erro: 'O sistema já foi inicializado.'
      });
    }

    if (e.message === 'USUARIOS_EXISTENTES') {
      return res.status(409).json({
        erro: 'Foram encontrados usuários antes da inicialização.'
      });
    }

    if (String(e.message).includes('UNIQUE constraint failed: usuarios.email')) {
      return res.status(409).json({
        erro: 'Já existe um usuário com este e-mail.'
      });
    }

    if (String(e.message).includes('UNIQUE constraint failed: usuarios.cpf')) {
      return res.status(409).json({
        erro: 'Já existe um usuário com este CPF.'
      });
    }

    console.error('Erro ao inicializar o sistema:', e);

    return res.status(500).json({
      erro: 'Não foi possível inicializar o sistema.'
    });
  }
});

router.post('/login', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const senha = String(req.body.senha || '');

  if (!email || !senha || email.length > 254 || senha.length > 200) {
    return res.status(400).json({ erro: 'Informe email e senha válidos.' });
  }

  const usuario = db.prepare('SELECT * FROM usuarios WHERE email = ?').get(email);

  if (!usuario || !usuario.ativo || !bcrypt.compareSync(senha, usuario.senha_hash)) {
    return res.status(401).json({ erro: 'Email ou senha inválidos.' });
  }

  const dadosUsuario = {
    id: usuario.id,
    nome: usuario.nome,
    email: usuario.email,
    papel: usuario.papel,
  };
  res.json({ token: gerarToken(dadosUsuario), usuario: dadosUsuario });
});

module.exports = router;
