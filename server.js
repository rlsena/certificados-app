require('dotenv').config();
const express = require('express');
const path = require('path');

const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const alunoRoutes = require('./routes/aluno');

const app = express();
app.set('trust proxy', 'loopback');

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb', strict: true }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

const tentativasLogin = new Map();
function limitarLogin(req, res, next) {
  const agora = Date.now();
  const janela = 15 * 60 * 1000;
  const chave = req.ip;
  const registro = tentativasLogin.get(chave);
  if (!registro || agora - registro.inicio > janela) {
    tentativasLogin.set(chave, { inicio: agora, total: 1 });
    return next();
  }
  registro.total += 1;
  if (registro.total > 20) {
    return res.status(429).json({ erro: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' });
  }
  next();
}

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// Frontend estático (login, painel admin, painel aluno)
app.use(express.static(path.join(__dirname, 'public')));


// Imagens de template não são sensíveis, podem ser servidas diretamente
app.use('/uploads/templates', express.static(path.join(__dirname, 'uploads', 'templates')));
// uploads/pfx e uploads/certificados NÃO são servidos como estático de propósito —
// certificados só saem por rota autenticada (routes/aluno.js), e o .pfx nunca é exposto.

app.use('/api/auth/login', limitarLogin);
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/aluno', alunoRoutes);

app.get('/api/saude', (req, res) => res.json({ ok: true }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor rodando em http://localhost:${PORT}`);
});
