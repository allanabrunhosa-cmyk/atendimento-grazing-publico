import {createHash} from 'node:crypto';
// Acesso delegado pelo HUB: a conexão MCP usa o Atendimento em nome de um usuário do
// HUB. O HUB grava um token de vida curta (só o hash) e o Atendimento o confere pela
// view central somente leitura. Leitura: token simples, só GET nas rotas da lista.
// Escrita (desde 04/12/2026): o token vem de outra view e carrega o hash do pedido
// exato (método, rota e corpo). Ele não serve para nenhum outro pedido.
const ROTAS_LEITURA_DELEGADA=new Set(['/conversas','/historico','/contatos','/contato','/pipeline','/agenda','/atividades','/status','/equipe','/modelos','/mensagens/estado']);
/** Só GET e só as rotas da lista. Rota nova de leitura precisa entrar aqui de propósito. */
export const leituraDelegadaPermitida=(metodo:string|undefined,rota:string)=>metodo==='GET'&&ROTAS_LEITURA_DELEGADA.has(rota);
/** Token opaco de 32 bytes em base64url, no cabeçalho Authorization. */
export function tokenDelegado(authorization:unknown){const m=typeof authorization==='string'?/^Bearer ([a-zA-Z0-9_-]{43})$/.exec(authorization):null;return m?m[1]:null;}

const ROTAS_ESCRITA_DELEGADA:Record<string,'POST'|'PUT'>={'/mensagens/envio':'POST','/mensagens/tentar-novamente':'POST','/contatos/criar':'POST','/contatos/editar':'PUT','/contatos/iniciar-conversa':'POST','/pipeline':'POST','/agenda':'PUT'};
const CONVERSA_ESCRITA_DELEGADA=/^\/conversa\/[a-f0-9-]{36}\/(acao|lembrete)$/i;
/** Lista fechada de escritas. Configuração, modelos, agente, anexos e rascunho ficam fora. */
export const rotaEscritaDelegada=(metodo:string|undefined,rota:string)=>ROTAS_ESCRITA_DELEGADA[rota]===metodo||metodo==='POST'&&CONVERSA_ESCRITA_DELEGADA.test(rota);
/** Confere o corpo: ações conhecidas da conversa e envio só de texto ou modelo, sem anexo. */
export function escritaDelegadaPermitida(metodo:string|undefined,rota:string,corpo:Record<string,unknown>){
 if(!rotaEscritaDelegada(metodo,rota))return false;
 if(/\/acao$/i.test(rota))return ['assumir','transferir','encerrar','reabrir','nota','etiquetas','pausar','ia'].includes(String(corpo.acao));
 if(rota==='/mensagens/envio')return ['text','template'].includes(String(corpo.tipo))&&corpo.anexoId===undefined;
 return true;
}
/** Hash que amarra o token de escrita a um único pedido. O HUB calcula o mesmo valor. */
export const hashPedidoDelegado=(metodo:string,rota:string,corpo:Buffer)=>createHash('sha256').update(metodo+'\n'+rota+'\n').update(corpo).digest('hex');
