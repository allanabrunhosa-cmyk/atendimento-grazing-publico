// Leitura delegada pelo HUB: a conexão MCP consulta o Atendimento em nome de um
// usuário do HUB. O HUB grava um token de vida curta (só o hash) e o Atendimento
// o confere pela view central somente leitura. Nada grava, envia ou altera estado.
const ROTAS_LEITURA_DELEGADA=new Set(['/conversas','/historico','/contatos','/contato','/pipeline','/agenda','/atividades','/status','/equipe']);
/** Só GET e só as rotas da lista. Rota nova de leitura precisa entrar aqui de propósito. */
export const leituraDelegadaPermitida=(metodo:string|undefined,rota:string)=>metodo==='GET'&&ROTAS_LEITURA_DELEGADA.has(rota);
/** Token opaco de 32 bytes em base64url, no cabeçalho Authorization. */
export function tokenDelegado(authorization:unknown){const m=typeof authorization==='string'?/^Bearer ([a-zA-Z0-9_-]{43})$/.exec(authorization):null;return m?m[1]:null;}
