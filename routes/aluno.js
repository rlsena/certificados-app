const express = require('express');
const path = require('path');
const fs = require('fs');
const db = require('../db/database');
const { autenticar } = require('../middleware/auth');
const { gerarCertificadoPdf } = require('../services/pdfService');
const { assinarPdf } = require('../services/assinaturaService');
const { descriptografar } = require('../services/criptoService');

const router = express.Router();
router.use(autenticar);

const PASTA_CERTIFICADOS = path.join(__dirname, '..', 'uploads', 'certificados');

function normalizarCpf(valor) {
  return String(valor || '').replace(/\D/g, '');
}

function formatarCpf(valor) {
  const cpf = normalizarCpf(valor);

  if (cpf.length !== 11) {
    return cpf;
  }

  return cpf.replace(
    /(\d{3})(\d{3})(\d{3})(\d{2})/,
    '$1.$2.$3-$4'
  );
}

function formatarCnpj(valor) {
  const cnpj = String(valor || '').replace(/\D/g, '');

  if (cnpj.length !== 14) {
    return cnpj;
  }

  return cnpj.replace(
    /(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/,
    '$1.$2.$3/$4-$5'
  );
}

// Treinamentos associados ao aluno autenticado
router.get('/treinamentos-disponiveis', (req, res) => {
  const treinamentos = db.prepare(`
    SELECT
      t.id,
      t.titulo,
      t.subtitulo,
      t.carga_horaria,
      r.nome AS responsavel_nome
    FROM treinamentos t
    JOIN alunos_treinamentos at
      ON at.treinamento_id = t.id
    JOIN responsaveis r
      ON r.id = t.responsavel_id
    WHERE at.usuario_id = ?
      AND t.ativo = 1
    ORDER BY t.titulo
  `).all(req.usuario.id);

  return res.json(treinamentos);
});

router.get('/minhas-solicitacoes', (req, res) => {
  const solicitacoes = db
    .prepare(
      `SELECT s.id, s.status, s.criado_em, s.assinado_em, t.titulo AS treinamento_titulo
       FROM solicitacoes_certificado s
       JOIN treinamentos t ON t.id = s.treinamento_id
       WHERE s.usuario_id = ?
       ORDER BY s.criado_em DESC`
    )
    .all(req.usuario.id);
  res.json(solicitacoes);
});

// Aluno preenche nome + CPF, escolhe o treinamento, e o sistema monta e assina na hora
router.post('/solicitar-certificado', async (req, res) => {
  const { treinamento_id, nome, cpf } = req.body;

  if (!treinamento_id || !nome || !cpf) {
    return res.status(400).json({ erro: 'Preencha nome, CPF e selecione o treinamento.' });
  }

const aluno = db.prepare(`
  SELECT
    id,
    nome,
    cpf,
    empresa,
    cnpj,
    cargo
  FROM usuarios
  WHERE id = ?
    AND papel = 'aluno'
    AND ativo = 1
`).get(req.usuario.id);


if (!aluno) {
  return res.status(404).json({
    erro: 'Aluno não encontrado.'
  });
}

const cpfInformado = normalizarCpf(cpf);
const cpfCadastrado = normalizarCpf(aluno.cpf);

if (
  cpfInformado.length !== 11 ||
  cpfInformado !== cpfCadastrado
) {
  return res.status(400).json({
    erro: 'O CPF informado não corresponde ao CPF cadastrado para este usuário.'
  });
}

const solicitacaoAberta = db.prepare(`
  SELECT id
  FROM solicitacoes_certificado
  WHERE usuario_id = ?
    AND treinamento_id = ?
    AND status IN (
      'pendente',
      'solicitado',
      'baixando'
    )
`).get(
  req.usuario.id,
  treinamento_id
);

if (solicitacaoAberta) {
  return res.status(409).json({
    erro: 'Já existe um certificado aguardando download para este treinamento.'
  });
}

const treinamento = db.prepare(`
  SELECT
    t.*,
    r.nome AS responsavel_nome,
    r.certificado_path,
    r.certificado_senha_cripto
  FROM treinamentos t
  JOIN alunos_treinamentos at
    ON at.treinamento_id = t.id
  JOIN responsaveis r
    ON r.id = t.responsavel_id
  WHERE t.id = ?
    AND at.usuario_id = ?
    AND t.ativo = 1
`).get(
  treinamento_id,
  req.usuario.id
);

  if (!treinamento) {
    return res.status(404).json({ erro: 'Treinamento não encontrado ou não associado a este aluno.' });
  }
  if (!treinamento.template_id) {
    return res.status(400).json({ erro: 'Este treinamento não tem template de certificado configurado.' });
  }

  const template = db
    .prepare('SELECT * FROM templates_certificado WHERE id = ?')
    .get(treinamento.template_id);
  const campos = db
    .prepare('SELECT * FROM campos_template WHERE template_id = ?')
    .all(treinamento.template_id);

  // registra a solicitação já de início, com status "pendente"
  const info = db
    .prepare(
      `INSERT INTO solicitacoes_certificado (usuario_id, treinamento_id, nome, cpf, status)
       VALUES (?, ?, ?, ?, 'pendente')`
    )
    .run(
  req.usuario.id,
  treinamento_id,
  aluno.nome,
  formatarCpf(aluno.cpf)
);
  const solicitacaoId = info.lastInsertRowid;

  try {
    const dados = {
      nome: aluno.nome,
      cpf: formatarCpf(aluno.cpf),
      empresa: aluno.empresa || '',
      cnpj: formatarCnpj(aluno.cnpj),
      cargo: aluno.cargo || '',
      treinamento: treinamento.titulo,
      subtitulo: treinamento.subtitulo || '',
      carga_horaria: treinamento.carga_horaria,
      responsavel: treinamento.responsavel_nome,
      data: new Date().toLocaleDateString('pt-BR'),
    };

    const pdfBytes = await gerarCertificadoPdf(template, campos, dados);
    const pdfBuffer = Buffer.from(pdfBytes);


const senhaPfx = await descriptografar(
  treinamento.certificado_senha_cripto
);

const {
  pdfAssinado,
  hashSha256
} = await assinarPdf(
  pdfBuffer,
  treinamento.certificado_path,
  senhaPfx,
  {
    nome: treinamento.responsavel_nome,
    motivo: `Certificado de conclusão: ${treinamento.titulo}`,
    local: 'Brasil'
  }
);

// A senha descriptografada permanece somente nesta execução.

if (!fs.existsSync(PASTA_CERTIFICADOS)) {
  fs.mkdirSync(
    PASTA_CERTIFICADOS,
    {
      recursive: true
    }
  );
}

const pdfPath = path.join(
  PASTA_CERTIFICADOS,
  `${solicitacaoId}.pdf`
);

fs.writeFileSync(
  pdfPath,
  pdfAssinado
);

db.prepare(`
  UPDATE solicitacoes_certificado
  SET
    pdf_path = ?,
    hash_pdf = ?,
    status = 'solicitado',
    assinado_em = CURRENT_TIMESTAMP
  WHERE id = ?
`).run(
  pdfPath,
  hashSha256,
  solicitacaoId
);

    res.status(201).json({
  id: solicitacaoId,
  status: 'solicitado'
});
  } catch (erro) {
    db.prepare(
      `UPDATE solicitacoes_certificado SET status = 'erro', erro_mensagem = ? WHERE id = ?`
    ).run(erro.message, solicitacaoId);
    console.error('Erro ao gerar/assinar certificado:', erro);
    res.status(500).json({ erro: 'Não foi possível gerar o certificado. Contate a equipe responsável.' });
  }
});

// Download do PDF assinado (só o próprio aluno dono da solicitação)
router.get('/solicitacoes/:id/pdf', (req, res, next) => {
  const solicitacaoId = Number(req.params.id);

  if (
    !Number.isSafeInteger(solicitacaoId) ||
    solicitacaoId < 1
  ) {
    return res.status(400).json({
      erro: 'ID de solicitação inválido.'
    });
  }

  const solicitacao = db.prepare(`
    SELECT
      id,
      usuario_id,
      treinamento_id,
      pdf_path,
      status
    FROM solicitacoes_certificado
    WHERE id = ?
      AND usuario_id = ?
  `).get(
    solicitacaoId,
    req.usuario.id
  );

  if (
    !solicitacao ||
    solicitacao.status !== 'solicitado' ||
    !solicitacao.pdf_path
  ) {
    return res.status(404).json({
      erro: 'Certificado não disponível para download.'
    });
  }

  if (!fs.existsSync(solicitacao.pdf_path)) {
    return res.status(404).json({
      erro: 'Arquivo do certificado não encontrado.'
    });
  }

  const reserva = db.prepare(`
    UPDATE solicitacoes_certificado
    SET status = 'baixando'
    WHERE id = ?
      AND usuario_id = ?
      AND status = 'solicitado'
  `).run(
    solicitacaoId,
    req.usuario.id
  );

  if (reserva.changes !== 1) {
    return res.status(409).json({
      erro: 'Este certificado já está sendo baixado ou já foi baixado.'
    });
  }

  res.download(
    solicitacao.pdf_path,
    `certificado-${solicitacaoId}.pdf`,
    erro => {
      if (erro) {
        db.prepare(`
          UPDATE solicitacoes_certificado
          SET status = 'solicitado'
          WHERE id = ?
            AND status = 'baixando'
        `).run(solicitacaoId);

        if (!res.headersSent) {
          return next(erro);
        }

        console.error(
          'Falha durante o download do certificado:',
          erro
        );

        return;
      }

      const concluirDownload = db.transaction(() => {
        db.prepare(`
          UPDATE solicitacoes_certificado
          SET
            status = 'baixado',
            baixado_em = CURRENT_TIMESTAMP,
            pdf_path = NULL
          WHERE id = ?
            AND status = 'baixando'
        `).run(solicitacaoId);

        db.prepare(`
          DELETE FROM alunos_treinamentos
          WHERE usuario_id = ?
            AND treinamento_id = ?
        `).run(
          solicitacao.usuario_id,
          solicitacao.treinamento_id
        );
      });

      concluirDownload();

      try {
        if (fs.existsSync(solicitacao.pdf_path)) {
          fs.unlinkSync(solicitacao.pdf_path);
        }
      } catch (erroArquivo) {
        console.error(
          'Download concluído, mas não foi possível remover o PDF:',
          erroArquivo
        );
      }
    }
  );
});


module.exports = router;
