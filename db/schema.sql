-- Usuários do sistema (alunos e admins)
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  cpf TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  empresa TEXT,
  cnpj TEXT,
  cargo TEXT,
  senha_hash TEXT NOT NULL,
  papel TEXT NOT NULL DEFAULT 'aluno' CHECK (papel IN ('aluno', 'admin')),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  criado_em TEXT DEFAULT CURRENT_TIMESTAMP,
  atualizado_em TEXT
);

-- Pessoas responsáveis por assinar certificados, cada uma com seu certificado A1
CREATE TABLE IF NOT EXISTS responsaveis (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  cpf TEXT NOT NULL,
  email TEXT,
  certificado_path TEXT NOT NULL,          -- caminho do arquivo .pfx no servidor
  certificado_senha_cripto TEXT NOT NULL,  -- senha do .pfx, criptografada (AES-256-GCM)
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Templates de certificado (imagem de fundo fornecida pela equipe)
CREATE TABLE IF NOT EXISTS templates_certificado (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  imagem_path TEXT NOT NULL,
  largura_px INTEGER NOT NULL,
  altura_px INTEGER NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Posição de cada campo de texto dentro do template
-- chave esperada: nome | cpf | treinamento | subtitulo | carga_horaria | responsavel | data
CREATE TABLE IF NOT EXISTS campos_template (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  template_id INTEGER NOT NULL
    REFERENCES templates_certificado(id) ON DELETE CASCADE,
  chave TEXT NOT NULL,
  x REAL NOT NULL,
  y REAL NOT NULL,
  tamanho_fonte INTEGER NOT NULL DEFAULT 24,
  alinhamento TEXT NOT NULL DEFAULT 'center',
  cor TEXT NOT NULL DEFAULT '#000000',
  visivel INTEGER NOT NULL DEFAULT 1
    CHECK (visivel IN (0, 1)),
  fonte TEXT NOT NULL DEFAULT 'Helvetica',
  negrito INTEGER NOT NULL DEFAULT 0
    CHECK (negrito IN (0, 1)),
  italico INTEGER NOT NULL DEFAULT 0
    CHECK (italico IN (0, 1)),
  largura_maxima REAL
);

-- Treinamentos cadastrados pela equipe
CREATE TABLE IF NOT EXISTS treinamentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo TEXT NOT NULL,
  subtitulo TEXT,
  carga_horaria TEXT NOT NULL,
  responsavel_id INTEGER NOT NULL REFERENCES responsaveis(id),
  template_id INTEGER NOT NULL REFERENCES templates_certificado(id),
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Treinamentos associados individualmente a cada aluno
CREATE TABLE IF NOT EXISTS alunos_treinamentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL
    REFERENCES usuarios(id) ON DELETE CASCADE,
  treinamento_id INTEGER NOT NULL
    REFERENCES treinamentos(id) ON DELETE CASCADE,
  criado_em TEXT DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (usuario_id, treinamento_id)
);

-- Cada solicitação de certificado feita por um aluno
CREATE TABLE IF NOT EXISTS solicitacoes_certificado (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  treinamento_id INTEGER NOT NULL REFERENCES treinamentos(id),
  nome TEXT NOT NULL,
  cpf TEXT NOT NULL,
  pdf_path TEXT,
  hash_pdf TEXT,
  status TEXT NOT NULL DEFAULT 'pendente', -- pendente | assinado | erro
  erro_mensagem TEXT,
  criado_em TEXT DEFAULT CURRENT_TIMESTAMP,
  assinado_em TEXT,
  baixado_em TEXT
);
