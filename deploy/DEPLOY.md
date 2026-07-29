# Sistema de Certificados Self-Service

## Visão geral

O Sistema de Certificados Self-Service permite cadastrar treinamentos, associá-los aos alunos e gerar certificados em PDF assinados digitalmente.

A equipe responsável pela administração do sistema cadastra:

- usuários administradores e alunos;
- responsáveis pela assinatura dos certificados;
- templates de certificados;
- treinamentos;
- associações entre alunos e treinamentos.

Depois que um treinamento é associado ao aluno, ele pode entrar no portal, emitir o próprio certificado e realizar o download do PDF assinado digitalmente.

## Funcionamento

### 1. Cadastro do responsável

Cada treinamento deve possuir um responsável pela assinatura dos certificados.

No cadastro do responsável, devem ser informados:

- nome;
- CPF;
- e-mail, quando aplicável;
- certificado digital do tipo **PFX/P12**;
- senha do certificado digital.

> O arquivo PFX contém uma chave privada e deve ser tratado como informação altamente sensível. Utilize apenas certificados autorizados e mantenha cópias de segurança protegidas.

### 2. Cadastro do template

Antes de cadastrar o treinamento, deve ser criada uma imagem do certificado sem os dados variáveis do aluno e do curso.

Essa imagem será enviada ao sistema como template. Depois do upload, a equipe configura a posição e a aparência de cada campo, como:

- nome do aluno;
- CPF;
- empresa;
- CNPJ;
- cargo;
- título e subtítulo do treinamento;
- carga horária;
- responsável;
- data de emissão;
- demais informações configuráveis.

### 3. Cadastro do treinamento

Cada treinamento é cadastrado com:

- título e subtítulo;
- carga horária;
- responsável pela assinatura;
- template de certificado.

Um treinamento não pode ser criado sem responsável e template.

### 4. Associação ao aluno

Quando o aluno conclui o treinamento, a equipe administrativa associa o treinamento à sua conta.

O aluno deve estar previamente cadastrado no sistema. Depois da associação, ele poderá:

1. entrar no portal;
2. confirmar seus dados;
3. solicitar a emissão;
4. gerar o PDF assinado digitalmente;
5. realizar o download do certificado.

O download é permitido uma única vez por liberação. Caso seja necessária uma segunda via, a equipe deverá liberar novamente o treinamento para o aluno.

---

# Guia de deploy

## Requisitos recomendados

| Recurso | Requisito |
|---|---|
| Sistema operacional | Ubuntu Server 22.04 ou 24.04 LTS, 64 bits |
| Processador | 2 vCPUs ou mais |
| Memória | 4 GB ou mais |
| Disco | Mínimo de 30 GB |
| Rede | Endereço IP fixo ou reserva DHCP |
| Acesso administrativo | SSH com chave |

O espaço em disco deve ser dimensionado de acordo com a quantidade de templates, certificados PFX, backups e documentos temporários esperados.

## Ambientes compatíveis

O sistema pode ser implantado:

- em uma máquina virtual dentro da rede local;
- em um servidor Linux físico;
- em uma VM na Azure, AWS ou outro provedor de nuvem;
- em uma VPS com Ubuntu Server.

### Ambiente local

Em uma instalação exclusivamente interna, o aluno deverá estar conectado à rede local ou à VPN da instituição para acessar o sistema.

### Ambiente público

Para acesso pela Internet, devem ser utilizados:

- domínio ou subdomínio;
- certificado HTTPS emitido por uma autoridade confiável;
- firewall liberando somente as portas necessárias;
- autenticação SSH exclusivamente por chave;
- rotina de backup externo.

Não exponha diretamente a porta `3000`. O acesso externo deve ocorrer pelo Nginx nas portas `80` e `443`.

## Arquivos de instalação

O pacote utilizado no servidor deve conter:

```text
install.sh
certificados-app-instalacao.zip
```

O arquivo `install.sh` é o instalador externo responsável por descompactar o projeto e iniciar o menu de implantação.

Dentro do ZIP, a estrutura deve começar pela pasta:

```text
certificados-app/
```

O instalador do projeto está em:

```text
certificados-app/deploy/install.sh
```

> Não copie apenas o `install.sh` para fora da pasta `deploy`, pois ele depende dos demais scripts e arquivos presentes no mesmo diretório.

## Preparação do ZIP

No computador em que está a versão atualizada do projeto, abra o terminal na pasta que contém `certificados-app` e execute:

```bash
zip -r certificados-app-instalacao.zip certificados-app \
  -x 'certificados-app/.git/*' \
     'certificados-app/node_modules/*' \
     'certificados-app/.env' \
     'certificados-app/db/*.db' \
     'certificados-app/db/*.sqlite*' \
     'certificados-app/storage/*' \
     'certificados-app/uploads/pfx/*' \
     'certificados-app/uploads/certificados/*' \
     'certificados-app/logs/*' \
     'certificados-app/*.certbackup'
```

Antes de enviar o ZIP, confirme que ele não contém:

- `.env`;
- banco de dados operacional;
- chave mestra;
- PFX/P12;
- senhas;
- certificados gerados;
- arquivos de backup;
- `node_modules`;
- diretório `.git`.

Os diretórios operacionais necessários serão criados pelo processo de instalação.

## Envio para o servidor

Copie o instalador e o ZIP para o diretório pessoal do usuário administrativo da máquina Linux:

```bash
scp install.sh \
  certificados-app-instalacao.zip \
  usuario@IP_DO_SERVIDOR:/home/usuario/
```

Entre no servidor:

```bash
ssh usuario@IP_DO_SERVIDOR
```

Acesse o diretório:

```bash
cd /home/usuario
```

Confirme os arquivos:

```bash
ls -lh install.sh certificados-app-instalacao.zip
```

## Execução

Se necessário, conceda permissão de execução:

```bash
chmod +x install.sh
```

Execute:

```bash
sudo ./install.sh
```

Quando o menu for apresentado, escolha:

```text
1 - Deploy completo
```

O deploy completo executará:

1. hardening básico do sistema operacional;
2. configuração do UFW e Fail2ban;
3. instalação do Node.js e das dependências do ambiente;
4. instalação das dependências da aplicação;
5. criação do usuário de serviço;
6. configuração das permissões;
7. instalação do serviço systemd;
8. configuração do Nginx;
9. criação do certificado local, quando aplicável;
10. inicialização e teste de saúde da aplicação.

> Caso o instalador informe que o sistema operacional precisa ser reiniciado, reinicie a máquina, execute novamente o `install.sh` e selecione outra vez a opção de deploy completo.

## Primeiro acesso

Ao final da instalação, o endereço de acesso será exibido no terminal.

Em uma implantação local, ele será semelhante a:

```text
https://192.168.1.20
```

Em uma implantação pública com domínio:

```text
https://certificados.exemplo.com.br
```

No primeiro acesso, escolha uma das opções:

### Inicializar um sistema novo

Cadastre o primeiro usuário administrador, informando:

- nome;
- CPF;
- e-mail;
- senha administrativa.

Esse usuário terá acesso às funções de configuração e cadastro.

### Recuperar uma instalação

Se houver um backup anterior:

1. selecione o arquivo `.certbackup`;
2. informe a senha utilizada na criação do backup;
3. aguarde a restauração;
4. entre com um usuário administrativo presente no backup.

## Validação pós-instalação

No servidor, verifique o serviço:

```bash
sudo systemctl status certificados.service
```

Teste a aplicação Node localmente:

```bash
curl http://127.0.0.1:3000/api/saude
```

Valide o Nginx:

```bash
sudo nginx -t
sudo systemctl status nginx
```

Confira o firewall:

```bash
sudo ufw status verbose
```

As portas externas normalmente permitidas são:

```text
22/tcp   SSH
80/tcp   HTTP
443/tcp  HTTPS
```

A porta `3000/tcp` não deve estar liberada externamente.

## Teste funcional recomendado

Depois da inicialização:

1. entre com o administrador;
2. cadastre um responsável de teste;
3. envie um template;
4. cadastre um treinamento;
5. cadastre um aluno;
6. associe o treinamento ao aluno;
7. entre com o aluno;
8. gere e baixe um certificado;
9. valide a assinatura digital do PDF;
10. crie e teste um backup em ambiente controlado.

## Logs e diagnóstico

Para acompanhar a aplicação:

```bash
sudo journalctl \
  -u certificados.service \
  -f
```

Para consultar os últimos registros:

```bash
sudo journalctl \
  -u certificados.service \
  -n 100 \
  --no-pager
```

## Backup

Crie backups regularmente pela área administrativa e mantenha pelo menos uma cópia:

- fora da VM ou VPS;
- criptografada;
- em armazenamento controlado;
- com a senha sob custódia segura;
- periodicamente testada em um ambiente isolado.

Um backup armazenado somente no mesmo servidor não protege contra perda da máquina, corrupção do disco ou comprometimento completo do ambiente.

## Atualizações

Antes de atualizar a aplicação:

1. gere um backup;
2. copie o backup para fora do servidor;
3. confirme a integridade do pacote de atualização;
4. preserve `.env`, banco, uploads, PFX, certificados e logs;
5. execute a atualização em uma janela acompanhada;
6. valide `/api/saude` e o fluxo de emissão após a atualização.

O deploy completo é destinado principalmente à instalação de ambientes novos. Atualizações de produção devem utilizar um procedimento que preserve explicitamente todos os dados persistentes.

## Checklist final

- [ ] Serviço `certificados.service` ativo
- [ ] Nginx ativo e configuração validada
- [ ] Porta 3000 indisponível externamente
- [ ] UFW ativo
- [ ] Fail2ban ativo
- [ ] Login SSH por chave validado
- [ ] Primeiro administrador criado ou backup restaurado
- [ ] Login administrativo testado
- [ ] Emissão de certificado testada
- [ ] Assinatura digital do PDF validada
- [ ] Backup criado e armazenado fora do servidor
- [ ] HTTPS confiável configurado em ambientes públicos

