// Uso: node scripts/criar-admin.js "Nome" "cpf" "email@exemplo.com" "senha"
require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('../db/database');

const [nome, cpf, email, senha] = process.argv.slice(2);

if (!nome || !cpf || !email || !senha) {
  console.log('Uso: node scripts/criar-admin.js "Nome" "cpf" "email@exemplo.com" "senha"');
  process.exit(1);
}

const existente = db.prepare('SELECT id FROM usuarios WHERE email = ?').get(email);
if (existente) {
  console.log('Já existe um usuário com esse email.');
  process.exit(1);
}

const senhaHash = bcrypt.hashSync(senha, 10);
db.prepare('INSERT INTO usuarios (nome, cpf, email, senha_hash, papel) VALUES (?, ?, ?, ?, ?)').run(
  nome,
  cpf,
  email,
  senhaHash,
  'admin'
);

console.log(`Admin "${nome}" criado com sucesso.`);
