const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DB_PATH = path.join(__dirname, 'certificados.db');
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Aplica o schema (CREATE TABLE IF NOT EXISTS, então é seguro rodar sempre)
const schema = fs.readFileSync(SCHEMA_PATH, 'utf8');
db.exec(schema);

// Garante a tabela de configurações do sistema
db.exec(`
CREATE TABLE IF NOT EXISTS configuracao_sistema (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chave TEXT NOT NULL UNIQUE,
    valor TEXT NOT NULL,
    descricao TEXT
);
`);

const existeFlag = db.prepare(`
    SELECT COUNT(*) AS total
    FROM configuracao_sistema
    WHERE chave = 'sistema_inicializado'
`).get();

if (existeFlag.total === 0) {
    db.prepare(`
        INSERT INTO configuracao_sistema (chave, valor, descricao)
        VALUES (?, ?, ?)
    `).run(
        'sistema_inicializado',
        '0',
        'Indica se a configuração inicial do sistema já foi concluída.'
    );
}

// Migrações simples para bancos já existentes.
const colunasUsuarios = db.prepare('PRAGMA table_info(usuarios)').all().map((c) => c.name);
if (!colunasUsuarios.includes('ativo')) {
  db.exec('ALTER TABLE usuarios ADD COLUMN ativo INTEGER NOT NULL DEFAULT 1');
}
if (!colunasUsuarios.includes('atualizado_em')) {
  db.exec('ALTER TABLE usuarios ADD COLUMN atualizado_em TEXT');
}

if (!colunasUsuarios.includes('trocar_senha')) {
  db.exec('ALTER TABLE usuarios ADD COLUMN trocar_senha INTEGER NOT NULL DEFAULT 0');
}

module.exports = db;
