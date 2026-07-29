const jwt = require('jsonwebtoken');
const db = require('../db/database');

function autenticar(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ erro: 'Token não informado.' });
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    const usuario = db
      .prepare('SELECT id, nome, email, papel, ativo FROM usuarios WHERE id = ?')
      .get(payload.id);

    if (!usuario || !usuario.ativo) {
      return res.status(401).json({ erro: 'Usuário inexistente ou desativado.' });
    }

    // O papel é consultado no banco em toda requisição. Assim, alterações e
    // revogações têm efeito imediato, mesmo que exista um JWT antigo.
    req.usuario = usuario;
    next();
  } catch (e) {
    return res.status(401).json({ erro: 'Token inválido ou expirado.' });
  }
}

function exigirPapel(papel) {
  return (req, res, next) => {
    if (!req.usuario || req.usuario.papel !== papel) {
      return res.status(403).json({ erro: 'Acesso não permitido para este usuário.' });
    }
    next();
  };
}

module.exports = { autenticar, exigirPapel };
