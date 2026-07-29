# Sistema de Certificados

Protótipo funcional: a equipe cadastra responsáveis (cada um com seu certificado
digital `.pfx`), templates de certificado (imagem) e treinamentos. Quando um
aluno solicita um certificado, o sistema monta o PDF a partir do template e
assina digitalmente na hora, usando o certificado `.pfx` do responsável
vinculado ao treinamento.

## Como rodar

```bash
npm install
cp .env.example .env
```

Edite o `.env` e gere valores reais para `JWT_SECRET` e `MASTER_KEY`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
Use uma saída dessas para `MASTER_KEY` (precisa ter 64 caracteres) e outra
para `JWT_SECRET`.

Crie o primeiro usuário administrador:

```bash
node scripts/criar-admin.js "Seu Nome" "00000000000" "voce@email.com" "sua-senha"
```

Suba o servidor:

```bash
npm start
```

Acesse `http://localhost:3000/login.html`.
- Login com a conta admin criada acima → vai para `/admin/`
- Alunos se cadastram na própria tela de login → vão para `/aluno/`

## Fluxo de uso

1. **Admin → aba Responsáveis**: cadastre quem vai assinar, enviando o
   arquivo `.pfx` e a senha do certificado.
2. **Admin → aba Templates**: envie a imagem do certificado (o design pronto,
   em PNG ou JPG) e configure a posição (x, y), tamanho de fonte, alinhamento
   e cor de cada campo (nome, cpf, treinamento, subtítulo, carga_horaria,
   responsavel, data). As coordenadas usam origem no canto superior-esquerdo
   da imagem, em pixels.
3. **Admin → aba Treinamentos**: cadastre título, subtítulo, carga horária,
   escolha o responsável e o template, depois clique em "Liberar" para o
   treinamento aparecer para os alunos.
4. **Aluno**: loga, vê os treinamentos liberados, clica em "Solicitar
   certificado", informa nome e CPF — o sistema gera o PDF, assina com o
   certificado do responsável e libera o download na hora.

## Sobre a assinatura digital

A assinatura é feita localmente com `node-forge`, usando o certificado A1
(`.pfx`) do responsável, no formato **PKCS#7 destacado (detached)**: o
resultado é um arquivo `.p7s` que comprova a integridade e autoria do PDF,
sem alterar o PDF em si. Para conferir a validade de um certificado emitido:

```bash
openssl smime -verify -in certificado.p7s -inform DER \
  -content certificado.pdf -noverify -out /dev/null
```

(Remova `-noverify` e informe a cadeia de certificação real para validar
também a confiança na autoridade certificadora, não só a integridade.)

## Segurança da senha do certificado

A senha de cada `.pfx` é criptografada com AES-256-GCM antes de ir para o
banco (`services/criptoService.js`), usando uma chave mestra que fica **fora**
do banco de dados (variável de ambiente `MASTER_KEY`). Ela só é descriptografada
em memória, no exato momento da assinatura. Para produção real, o recomendado
é mover essa chave mestra para um cofre de segredos (Vault, AWS KMS, Azure Key
Vault) em vez de uma variável de ambiente simples — veja a conversa que gerou
este projeto para mais detalhes sobre os níveis de maturidade dessa proteção.

## Estrutura

```
server.js              servidor Express
db/schema.sql           schema do banco SQLite
routes/auth.js           login e cadastro
routes/admin.js          CRUD de responsáveis, templates e treinamentos
routes/aluno.js           listagem, solicitação e download de certificados
services/pdfService.js     monta o PDF a partir do template + dados
services/assinaturaService.js  assina o PDF com o .pfx (PKCS#7 detached)
services/criptoService.js   criptografa/descriptografa a senha do .pfx
public/                  frontend estático (login, painel admin, painel aluno)
```

## Próximos passos sugeridos

- Editor visual de posicionamento de campos (arrastar sobre a imagem em vez
  de digitar x/y manualmente)
- Notificação por e-mail quando o certificado for emitido
- Página pública de verificação (o aluno compartilha um link, qualquer um
  confere a autenticidade sem precisar logar)
- Logs de auditoria mais detalhados por operação de assinatura
# certificados-app
