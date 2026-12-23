import { primeiroNomeDisparo, slugCampanhaDisparo, tabelaListaDisparo, type SituacaoCampanhaDisparo } from './operacao-disparos';

/**
 * Canal E-mail da Central de Disparos. É o contrato entre o painel e o servidor, com o
 * HTML do e-mail num lugar só: a prévia da tela e o envio usam a mesma função.
 * O público vem de uma lista .csv, como no WhatsApp. No servidor real o canal só
 * aparece com disparosEmail.painel ligado na configuração.
 */

export type SituacaoEnvioEmail = 'na_fila' | 'enviado' | 'entregue' | 'aberto' | 'clicou' | 'falhou';
export type MotivoExclusaoEmail = 'email_invalido' | 'repetido' | 'descadastrado' | 'voltou' | 'denunciou' | 'recebeu_recente';
export type ComoSaiuEmail = 'link' | 'denuncia' | 'voltou' | 'equipe';
export type ModeloEmail = 'destaque' | 'produtos' | 'carta';

export const SITUACOES_ENVIO_EMAIL: Record<SituacaoEnvioEmail, string> = { na_fila: 'Na fila', enviado: 'Enviado', entregue: 'Entregue', aberto: 'Aberto', clicou: 'Clicou', falhou: 'Falhou' };
export const MOTIVOS_EXCLUSAO_EMAIL: Record<MotivoExclusaoEmail, string> = {
  email_invalido: 'E-mail inválido', repetido: 'Repetido na lista', descadastrado: 'Descadastrados', voltou: 'E-mail que já voltou',
  denunciou: 'Marcou como spam', recebeu_recente: 'Recebeu e-mail há pouco tempo',
};
export const COMO_SAIU_EMAIL: Record<ComoSaiuEmail, string> = { link: 'Link do rodapé', denuncia: 'Marcou como spam', voltou: 'O e-mail não existe', equipe: 'Marcado pela equipe' };
export const FALHAS_EMAIL: Record<string, string> = {
  inexistente: 'O endereço não existe. Sai das próximas campanhas.',
  caixa_cheia: 'A caixa de entrada está cheia.',
  recusado: 'O provedor da pessoa recusou o e-mail.',
  bloqueado: 'A Resend não envia mais para este endereço, porque ele já voltou ou reclamou.',
  nao_saiu: 'A Resend não conseguiu enviar.',
};
/** Por que a campanha parou sozinha. */
export const MOTIVOS_PAUSA_EMAIL: Record<string, string> = {
  FALHAS_ACIMA: 'Muitos e-mails não chegaram, acima do limite das Regras.',
  DENUNCIAS_ACIMA: 'Três ou mais pessoas marcaram como spam.',
  RESEND_COTA_CONTATOS: 'A Resend atingiu o limite de contatos do plano.',
  RESEND_COTA_ENVIOS: 'A Resend atingiu o limite de envios do plano.',
  RESEND_CHAVE_RECUSADA: 'A Resend recusou a chave de acesso.',
  RESEND_RECUSOU: 'A Resend recusou o pedido.',
  RESEND_LISTA_DIVERGENTE: 'A lista na Resend não ficou igual à da campanha. Nada desta parte saiu.',
  RESEND_INDISPONIVEL: 'A Resend ficou muito tempo sem responder.',
};
export const motivoPausaEmail = (codigo: string) => MOTIVOS_PAUSA_EMAIL[codigo] ?? `Parou sozinha (${codigo}).`;
export const falhaEmail = (codigo: string) => FALHAS_EMAIL[codigo] ?? `Não chegou (${codigo}).`;
export const MODELOS_EMAIL: Record<ModeloEmail, { nome: string; ajuda: string }> = {
  destaque: { nome: 'Destaque', ajuda: 'uma foto grande, texto curto e botão' },
  produtos: { nome: 'Produtos', ajuda: 'texto e até quatro produtos do site, com preço' },
  carta: { nome: 'Carta', ajuda: 'só texto e botão, como um recado' },
};

export type ProdutoEmail = { id: string; nome: string; preco: string; link: string; imagem: string | null };
export type ConteudoEmail = {
  assunto: string; previa: string; modelo: ModeloEmail; imagem: string | null; imagemDescricao: string;
  titulo: string; texto: string; produtos: ProdutoEmail[]; botaoTexto: string; botaoLink: string;
};
export type NumerosEmail = { publico: number; enviados: number; entregues: number; abertos: number; clicaram: number; descadastros: number; denuncias: number; falharam: number; pedidos: number; receita: string };
export type QuantidadeMotivoEmail = { motivo: MotivoExclusaoEmail; quantidade: number };
export type DiasEnvioEmail = 1 | 2 | 3;
export type CampanhaEmail = {
  id: string; nome: string; situacao: SituacaoCampanhaDisparo; conteudo: ConteudoEmail; lista: string | null; inicio: string | null; dias: DiasEnvioEmail; criadaPor: string;
  numeros: NumerosEmail; exclusoes: QuantidadeMotivoEmail[]; falhas: { codigo: string; quantidade: number }[]; versao: number; naFila: number; motivoPausa: string | null;
};
export type RemetenteEmail = { nome: string; endereco: string; dominioVerificado: boolean };
/** Contatos diferentes que o plano gratuito guarda e quantos já estão ocupados. */
export type CotaEmail = { limiteContatos: number; usados: number };
export type RegrasEmail = { respostasPara: string; emailsEquipe: string[]; intervaloDias: number; pausarFalhasPct: number; janelaPedidoDias: number };
export type DescadastroEmail = { id: string; nome: string; email: string; como: ComoSaiuEmail; campanha: string | null; em: string };
export type EnvioEmail = { id: string; campanhaId: string; campanha: string; nome: string; email: string; situacao: SituacaoEnvioEmail; em: string; descadastrou: boolean; pedido: { numero: string; valor: string } | null; falha: string | null };
export type TesteEmail = { assinatura: string; email: string; em: string };
export type PainelEmail = {
  envio: boolean; remetente: RemetenteEmail; cota: CotaEmail; campanhas: CampanhaEmail[]; produtos: ProdutoEmail[];
  regras: RegrasEmail; versaoRegras: number; descadastros: { total: number; registros: DescadastroEmail[] }; testes: TesteEmail[];
};
export type FiltroFeedEmail = 'todos' | 'entregues' | 'abertos' | 'clicaram' | 'pedidos' | 'descadastros' | 'falharam';
export type ConsultaFeedEmail = { periodo: 'hoje' | '7d' | '30d'; filtro: FiltroFeedEmail; campanhaId: string; busca: string };
export type FeedEmail = { numeros: NumerosEmail; registros: EnvioEmail[] };

export type ContatoEmail = { email: string; nome: string };
export type ListaEmail = { nome: string; contatos: ContatoEmail[]; invalidos: number; repetidos: number };
/** novos: contatos que ainda não ocupam lugar no plano. */
export type ConferenciaEmail = { linhas: number; exclusoes: QuantidadeMotivoEmail[]; recebem: number; novos: number; fora: { nome: string; email: string; motivo: MotivoExclusaoEmail }[] };
/** Com versao, edita a campanha; sem, cria. Com lista null, ficam os contatos já guardados. */
export type SalvarCampanhaEmail = {
  id: string; versao: number | null; nome: string; conteudo: ConteudoEmail; lista: ListaEmail | null; inicio: string | null; dias: DiasEnvioEmail;
  enviar: boolean; confirmacao: number; idempotencia: string;
};

export const LIMITE_LISTA_EMAIL = 5000;
export const LIMITE_PRODUTOS_EMAIL = 4;
export const HORAS_TESTE_EMAIL = 24;
export const LIMITE_EMAILS_EQUIPE = 10;
/** Imagem já reduzida no navegador. Pesada demais, o e-mail demora a abrir no celular. */
export const LIMITE_IMAGEM_EMAIL = 300 * 1024;
export const cabeNaCotaEmail = (cota: CotaEmail, novos: number) => cota.usados + novos <= cota.limiteContatos;

const FORMATO = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;
/** Domínios digitados errado com frequência. Não existem ou não são de quem comprou. */
const DOMINIO_ERRADO = /@(gmail\.(con|co|cm|com\.br)|gmial\.com|gmai\.com|gmal\.com|hotmail\.(con|co|cm)|hotmal\.com|hotmial\.com|outlook\.con|yahoo\.con)$/;
/** E-mail em minúsculas, ou null se não dá para enviar. */
export function emailDisparo(v: string): string | null {
  const e = v.trim().replace(/^<|>$/g, '').toLowerCase();
  return e.length <= 254 && e.split('@')[0].length <= 64 && FORMATO.test(e) && !e.includes('..') && !/^\.|\.@/.test(e) && !DOMINIO_ERRADO.test(e) ? e : null;
}
export type ColunasEmail = { cabecalho: boolean; titulos: string[]; email: number; nome: number | null };
/** Acha a coluna do e-mail e a do nome, pelo título ou pelo conteúdo. */
export function colunasEmail(linhas: string[][]): ColunasEmail | null {
  if (!linhas.length) return null;
  const cabecalho = !linhas[0].some(c => c.includes('@')) && linhas[0].some(c => /\p{L}/u.test(c));
  const largura = Math.max(...linhas.slice(0, 50).map(l => l.length));
  const titulos = Array.from({ length: largura }, (_, i) => (cabecalho ? linhas[0][i] : '') || `Coluna ${i + 1}`);
  const dados = linhas.slice(cabecalho ? 1 : 0, cabecalho ? 51 : 50);
  const contagem = (teste: (v: string) => boolean) => titulos.map((_, i) => dados.filter(l => teste(l[i] ?? '')).length);
  const emails = contagem(v => !!emailDisparo(v)), email = emails.indexOf(Math.max(...emails));
  if (!emails[email]) return null;
  let nome = -1;
  if (cabecalho) for (const r of [/chamar|primeiro nome|first ?name/i, /^nome|nome$|name/i, /cliente|contato/i]) { nome = titulos.findIndex((t, i) => i !== email && r.test(t)); if (nome >= 0) break; }
  if (nome < 0) { const letras = contagem(v => /\p{L}/u.test(v) && !v.includes('@')); letras[email] = 0; const i = letras.indexOf(Math.max(...letras)); if (letras[i] > 0) nome = i; }
  return { cabecalho, titulos, email, nome: nome < 0 ? null : nome };
}
export type LeituraEmail = { linhas: number; contatos: ContatoEmail[]; invalidos: string[]; repetidos: number };
export function contatosEmail(linhas: string[][], c: ColunasEmail): LeituraEmail {
  const dados = linhas.slice(c.cabecalho ? 1 : 0), vistos = new Set<string>(), contatos: ContatoEmail[] = [], invalidos: string[] = [];
  let repetidos = 0;
  for (const l of dados) {
    const email = emailDisparo(l[c.email] ?? '');
    if (!email) { invalidos.push(l[c.email] || l.filter(Boolean).join(' · ')); continue; }
    if (vistos.has(email)) { repetidos++; continue; }
    vistos.add(email); contatos.push({ email, nome: primeiroNomeDisparo(c.nome === null ? '' : l[c.nome] ?? '') });
  }
  return { linhas: dados.length, contatos, invalidos, repetidos };
}
export type EntradaEmail = { nome: string; linhas: string[][]; colunas: ColunasEmail };
/** Lê o texto da lista. Devolve a mensagem de erro, ou a entrada se deu certo. */
export function lerListaEmail(texto: string, nome: string): EntradaEmail | string {
  const linhas = tabelaListaDisparo(texto);
  if (!linhas.length) return 'A lista está vazia.';
  if (linhas.length > LIMITE_LISTA_EMAIL + 1) return `A lista passa de ${LIMITE_LISTA_EMAIL.toLocaleString('pt-BR')} linhas. Divida em arquivos menores.`;
  const colunas = colunasEmail(linhas);
  return colunas ? { nome, linhas, colunas } : 'Não achei uma coluna com e-mails.';
}

const recusar = (codigo: string): never => { throw Error(codigo); };
const registro = (v: unknown, codigo: string) => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : recusar(codigo));
export function validarListaEmail(v: unknown): ListaEmail {
  const C = 'DISPARO_LISTA_INVALIDA', o = registro(v, C), vistos = new Set<string>();
  if (typeof o.nome !== 'string' || !o.nome.trim() || o.nome.length > 120 || !Array.isArray(o.contatos) || !o.contatos.length || o.contatos.length > LIMITE_LISTA_EMAIL) return recusar(C);
  const conta = (n: unknown) => (Number.isSafeInteger(n) && (n as number) >= 0 && (n as number) <= LIMITE_LISTA_EMAIL ? n as number : recusar(C));
  const contatos = (o.contatos as unknown[]).map(c => {
    const x = registro(c, C);
    if (typeof x.email !== 'string' || emailDisparo(x.email) !== x.email || vistos.has(x.email) || typeof x.nome !== 'string' || x.nome.length > 30 || /[\x00-\x1f]/.test(x.nome)) return recusar(C);
    vistos.add(x.email); return { email: x.email, nome: x.nome };
  });
  return { nome: o.nome.trim(), contatos, invalidos: conta(o.invalidos), repetidos: conta(o.repetidos) };
}
/** Só https: link de e-mail sem isso cai em aviso de segurança. */
export function linkEmail(v: string): string | null {
  try { const u = new URL(v.trim()); return u.protocol === 'https:' && !u.username && u.hostname.includes('.') && v.length <= 500 ? u.toString() : null; } catch { return null; }
}
const imagemValida = (v: unknown) => v === null || typeof v === 'string' && (/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length <= LIMITE_IMAGEM_EMAIL * 1.4 || !!linkEmail(v));
const NOME_EMAIL = /\{\{\s*nome\s*\}\}/i;
/** O e-mail chama a pessoa pelo nome em algum lugar do corpo. */
export const usaNomeEmail = (c: ConteudoEmail) => [c.previa, c.titulo, c.texto, c.botaoTexto].some(t => NOME_EMAIL.test(t));
/** O que falta para o e-mail poder sair, em frases para a tela. */
export function pendenciasConteudoEmail(c: ConteudoEmail): string[] {
  const p: string[] = [];
  if (!c.assunto.trim()) p.push('Escreva o assunto.');
  if (NOME_EMAIL.test(c.assunto)) p.push('O nome da pessoa só funciona no texto. Tire {{nome}} do assunto.');
  if (!c.texto.trim()) p.push('Escreva o texto.');
  if (c.modelo === 'destaque' && !c.imagem) p.push('Escolha a foto do modelo Destaque.');
  if (c.modelo === 'produtos' && !c.produtos.length) p.push('Escolha pelo menos um produto.');
  if (!c.botaoTexto.trim()) p.push('Escreva o texto do botão.');
  if (!linkEmail(c.botaoLink)) p.push('O link do botão precisa começar com https://.');
  return p;
}
export function validarConteudoEmail(v: unknown): ConteudoEmail {
  const C = 'DISPARO_EMAIL_CONTEUDO_INVALIDO', o = registro(v, C);
  const texto = (x: unknown, max: number) => (typeof x === 'string' && x.length <= max && !/[\x00-\x09\x0b-\x1f]/.test(x) ? x : recusar(C));
  if (typeof o.modelo !== 'string' || !Object.hasOwn(MODELOS_EMAIL, o.modelo) || !imagemValida(o.imagem) || !Array.isArray(o.produtos) || o.produtos.length > LIMITE_PRODUTOS_EMAIL) return recusar(C);
  const produtos = (o.produtos as unknown[]).map(x => {
    const p = registro(x, C); if (!imagemValida(p.imagem) || typeof p.link !== 'string' || !linkEmail(p.link)) return recusar(C);
    return { id: texto(p.id, 40), nome: texto(p.nome, 120), preco: texto(p.preco, 30), link: p.link, imagem: p.imagem as string | null };
  });
  const assunto = texto(o.assunto, 120), previa = texto(o.previa, 150); if (/\n/.test(assunto + previa)) return recusar(C);
  return { assunto, previa, modelo: o.modelo as ModeloEmail, imagem: o.imagem as string | null, imagemDescricao: texto(o.imagemDescricao, 150), titulo: texto(o.titulo, 120), texto: texto(o.texto, 4000), produtos, botaoTexto: texto(o.botaoTexto, 40), botaoLink: texto(o.botaoLink, 500) };
}
export function validarRegrasEmail(v: unknown): RegrasEmail {
  const C = 'DISPARO_REGRAS_INVALIDAS', r = registro(v, C), n = (x: unknown, min: number, max: number) => (Number.isSafeInteger(x) && (x as number) >= min && (x as number) <= max ? x as number : recusar(C));
  if (typeof r.respostasPara !== 'string' || emailDisparo(r.respostasPara) !== r.respostasPara || !Array.isArray(r.emailsEquipe) || r.emailsEquipe.length > LIMITE_EMAILS_EQUIPE || r.emailsEquipe.some(e => typeof e !== 'string' || emailDisparo(e) !== e)) return recusar(C);
  return { respostasPara: r.respostasPara, emailsEquipe: [...new Set(r.emailsEquipe as string[])], intervaloDias: n(r.intervaloDias, 1, 60), pausarFalhasPct: n(r.pausarFalhasPct, 1, 20), janelaPedidoDias: n(r.janelaPedidoDias, 1, 30) };
}
/** Identifica o conteúdo: o teste só vale para o e-mail exatamente como foi testado. */
export function assinaturaConteudoEmail(c: ConteudoEmail) {
  const t = JSON.stringify([c.assunto, c.previa, c.modelo, c.imagem, c.imagemDescricao, c.titulo, c.texto, c.produtos.map(p => [p.id, p.nome, p.preco, p.link, p.imagem]), c.botaoTexto, c.botaoLink]);
  let a = 2166136261, b = 5381; for (let i = 0; i < t.length; i++) { const x = t.charCodeAt(i); a = Math.imul(a ^ x, 16777619); b = Math.imul(b, 33) ^ x; }
  return (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
}

/** Troca {{nome}} pelo primeiro nome. Sem nome, tira também a vírgula: "Oi, {{nome}}!" vira "Oi!". */
export function comNomeEmail(texto: string, nome: string) {
  if (nome.trim()) return texto.replace(/\{\{\s*nome\s*\}\}/gi, () => nome.trim());
  return texto.replace(/(^|\n)\{\{\s*nome\s*\}\}[,!:]?[ \t]*(\p{L}?)/giu, (_, i: string, l: string) => i + l.toLocaleUpperCase('pt-BR')).replace(/,?[ \t]*\{\{\s*nome\s*\}\}/gi, '');
}
/** Marca o link para o pedido no site contar para a campanha. */
export function linkCampanhaEmail(link: string, campanha: string) {
  const u = new URL(link); u.searchParams.set('utm_source', 'email'); u.searchParams.set('utm_medium', 'disparo'); u.searchParams.set('utm_campaign', slugCampanhaDisparo(campanha)); return u.toString();
}
const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const SERIFA = "Georgia,'Times New Roman',serif", SEM = "Arial,Helvetica,sans-serif";
/** O e-mail inteiro. Usa tabelas e estilo na própria linha porque Outlook e Gmail ignoram o resto. */
export function htmlEmail(c: ConteudoEmail, { nome, campanha, descadastro }: { nome: string; campanha: string; descadastro: string }) {
  const t = (v: string) => esc(comNomeEmail(v, nome)), marcado = (l: string) => { const ok = linkEmail(l); return ok ? esc(linkCampanhaEmail(ok, campanha)) : '#'; };
  const linha = (conteudo: string, estilo: string) => `<tr><td style="${estilo}">${conteudo}</td></tr>`;
  const foto = c.modelo === 'destaque' ? c.imagem
    ? linha(`<a href="${marcado(c.botaoLink)}"><img src="${esc(c.imagem)}" alt="${esc(c.imagemDescricao)}" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0"></a>`, 'padding:0')
    : linha('Foto da campanha', `padding:90px 24px;background:#e9dcc3;color:#7a6c3f;font:bold 14px ${SEM};text-align:center`) : '';
  const titulo = c.titulo.trim() ? linha(t(c.titulo), `padding:32px 32px 0;font:bold 27px/1.25 ${SERIFA};color:#252b35`) : '';
  const paragrafos = c.texto.split(/\n{2,}/).map(p => p.trim()).filter(Boolean).map(p => `<p style="margin:0 0 16px">${t(p).replace(/\n/g, '<br>')}</p>`).join('');
  const cartao = (p: ProdutoEmail) => `<td width="50%" valign="top" style="padding:8px"><a href="${marcado(p.link)}" style="color:#252b35;text-decoration:none">${p.imagem ? `<img src="${esc(p.imagem)}" alt="${esc(p.nome)}" width="252" style="display:block;width:100%;height:auto;border:0;border-radius:8px">` : `<div style="padding:48px 8px;border-radius:8px;background:#e9dcc3;color:#7a6c3f;font:12px ${SEM};text-align:center">Foto do produto</div>`}<div style="padding-top:10px;font:bold 16px/1.3 ${SERIFA}">${esc(p.nome)}</div><div style="padding-top:4px;font:14px ${SEM};color:#7a6c3f">${esc(p.preco)}</div></a></td>`;
  const pares: string[] = []; if (c.modelo === 'produtos') for (let i = 0; i < c.produtos.length; i += 2) pares.push(`<tr>${cartao(c.produtos[i])}${c.produtos[i + 1] ? cartao(c.produtos[i + 1]) : '<td width="50%"></td>'}</tr>`);
  const produtos = pares.length ? linha(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${pares.join('')}</table>`, 'padding:0 24px 8px') : '';
  const botao = c.botaoTexto.trim() ? linha(`<a href="${marcado(c.botaoLink)}" style="display:inline-block;padding:15px 30px;border-radius:999px;background:#252b35;color:#ffffff;font:bold 15px ${SEM};text-decoration:none">${t(c.botaoTexto)}</a>`, 'padding:12px 32px 36px;text-align:center') : '';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t(c.assunto)}</title></head><body style="margin:0;padding:0;background:#f9f6e7">`
    + `<div style="display:none;max-height:0;overflow:hidden">${t(c.previa)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f9f6e7"><tr><td align="center" style="padding:20px 10px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden">`
    + linha('Grazing Table', `padding:22px 24px;border-bottom:1px solid #efe9d6;font:bold 22px ${SERIFA};color:#252b35;text-align:center`) + foto + titulo
    + linha(paragrafos, `padding:22px 32px 6px;font:16px/1.6 ${SEM};color:#3b424d`) + produtos + botao
    + `</table><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">` + linha(`Você recebeu este e-mail porque já comprou na Grazing Table.<br><a href="${esc(descadastro)}" style="color:#6b6340">Não quero mais receber</a>`, `padding:20px 24px;font:12px/1.7 ${SEM};color:#6b6340;text-align:center`)
    + `</table></td></tr></table></body></html>`;
}
