# Gerenciamento seguro de usuários

Implementado:
- criação de usuários aluno/admin somente pelo painel administrativo;
- listagem e busca de usuários;
- edição de nome, CPF, email, perfil, status e senha;
- exclusão com proteção do último administrador e da própria conta;
- bloqueio de exclusão quando existem certificados vinculados;
- desativação de conta com efeito imediato;
- validação e normalização no backend;
- consultas SQL parametrizadas;
- hash de novas senhas com bcrypt, custo 12;
- cadastro público desativado;
- mitigação de XSS na listagem de usuários;
- token aceito somente no cabeçalho Authorization nas rotas protegidas;
- cabeçalhos HTTP básicos de segurança e limite de tentativas de login.

A migração adiciona automaticamente os campos `ativo` e `atualizado_em` ao banco existente quando a aplicação inicia.
