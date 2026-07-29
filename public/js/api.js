function getToken() {
  return localStorage.getItem('token');
}

function getUsuario() {
  const raw = localStorage.getItem('usuario');
  return raw ? JSON.parse(raw) : null;
}

function escapeHtml(valor) {
  return String(valor ?? '').replace(/[&<>'"]/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  })[c]);
}

function logout() {
  localStorage.removeItem('token');
  localStorage.removeItem('usuario');
  window.location.href = '/login.html';
}

function exigirLogin(papelEsperado) {
  const usuario = getUsuario();
  if (!getToken() || !usuario) {
    window.location.href = '/login.html';
    return null;
  }
  if (papelEsperado && usuario.papel !== papelEsperado) {
    window.location.href = usuario.papel === 'admin' ? '/admin/' : '/aluno/';
    return null;
  }
  return usuario;
}

async function api(metodo, url, corpo, comoFormData) {
  const headers = {};
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const opcoes = { method: metodo, headers };

  if (comoFormData) {
    opcoes.body = corpo; // já é um FormData
  } else if (corpo !== undefined) {
    headers['Content-Type'] = 'application/json';
    opcoes.body = JSON.stringify(corpo);
  }

  const resp = await fetch(url, opcoes);
  if (resp.status === 204) return null;
  const dados = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    if (resp.status === 401 && url !== '/api/auth/login') logout();
    throw new Error(dados.erro || 'Erro na requisição.');
  }
  return dados;
}

function formatarDataSqlite(valor) {
  if (!valor) {
    return '';
  }

  const dataUtc = new Date(
    String(valor).replace(' ', 'T') + 'Z'
  );

  return dataUtc.toLocaleString('pt-BR');
}

function cpfValido(valor) {
  const cpf = String(valor || '').replace(/\D/g, '');

  if (cpf.length !== 11) {
    return false;
  }

  if (/^(\d)\1{10}$/.test(cpf)) {
    return false;
  }

  const calcularDigito = quantidade => {
    let soma = 0;

    for (let i = 0; i < quantidade; i++) {
      soma += Number(cpf[i]) * (quantidade + 1 - i);
    }

    const resto = (soma * 10) % 11;

    return resto === 10 ? 0 : resto;
  };

  return (
    calcularDigito(9) === Number(cpf[9]) &&
    calcularDigito(10) === Number(cpf[10])
  );
}

function cnpjValido(valor) {
  const cnpj = String(valor || '').replace(/\D/g, '');

  if (cnpj.length !== 14) {
    return false;
  }

  if (/^(\d)\1{13}$/.test(cnpj)) {
    return false;
  }

  const calcularDigito = base => {
    let peso = base.length - 7;
    let soma = 0;

    for (const numero of base) {
      soma += Number(numero) * peso--;

      if (peso < 2) {
        peso = 9;
      }
    }

    const resto = soma % 11;

    return resto < 2
      ? 0
      : 11 - resto;
  };

  const baseInicial = cnpj.slice(0, 12);
  const primeiroDigito = calcularDigito(baseInicial);

  const segundoDigito = calcularDigito(
    baseInicial + primeiroDigito
  );

  return cnpj === (
    baseInicial +
    primeiroDigito +
    segundoDigito
  );
}
