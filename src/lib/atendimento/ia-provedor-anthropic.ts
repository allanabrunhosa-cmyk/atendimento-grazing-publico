import 'server-only';
import {ferramentasConhecidasIA,validarPedidoIA,postJsonIA,lerConsumoIA,conferirChamadaRespostaIA} from './ia-provedor-comum';
import {RespostaForaDoFormatoIA,type PedidoIADireta,type RespostaIADireta,type MensagemIA} from './ia-provedor-tipos';
import {ESFORCO_API,ESFORCOS_IA,perfilModeloIA} from './ia-modelos';

type Chamada = {id: string;type: 'function';function: {name: string;arguments: string}};
export type ImagemIA = {mime: 'image/jpeg'|'image/png'|'image/webp'|'image/gif';base64: string};
type Bloco = {type: 'text';text: string}|{type: 'tool_use';id: string;name: string;input: Record<string,unknown>}|
  {type: 'tool_result';tool_use_id: string;content: string}|{type:'image';source:{type:'base64';media_type:ImagemIA['mime'];data:string}};
const ferramentasConhecidas=ferramentasConhecidasIA;
const identificador=/^[A-Za-z0-9_-]{1,200}$/;
const falhar=()=>{throw new Error('IA_RESPOSTA_INVALIDA');};
function converterMensagens(mensagens: MensagemIA[]) {
  const pendentes=new Set<string>();const vistos=new Set<string>();
  const saida: {role:'user'|'assistant';content: Bloco[]}[]=[];
  for(const m of mensagens) {
    if(m.content!==null&&(typeof m.content!=='string'||m.content.length>64000))falhar();
    if(m.role==='tool') {
      if(!m.tool_call_id||!pendentes.delete(m.tool_call_id)||m.content===null)falhar();
      const bloco: Bloco={type:'tool_result',tool_use_id:m.tool_call_id!,content:m.content!};
      const ultimo=saida.at(-1);
      if(ultimo?.role==='user'&&ultimo.content.every(b=>b.type==='tool_result'))ultimo.content.push(bloco);
      else saida.push({role:'user',content:[bloco]});
      continue;
    }
    if(pendentes.size||!['user','assistant'].includes(m.role))falhar();
    const blocos: Bloco[]=m.content?[{type:'text',text:m.content}]:[];
    if(m.imagem)blocos.unshift({type:'image',source:{type:'base64',media_type:m.imagem.mime,data:m.imagem.base64}});
    if(m.tool_calls) {
      if(m.role!=='assistant'||m.tool_calls.length>5)falhar();
      for(const c of m.tool_calls) {
        if(c.type!=='function'||!identificador.test(c.id)||vistos.has(c.id)||!ferramentasConhecidas.has(c.function.name)||c.function.arguments.length>64000)falhar();
        const input: unknown=JSON.parse(c.function.arguments);
        if(!input||typeof input!=='object'||Array.isArray(input))falhar();
        blocos.push({type:'tool_use',id:c.id,name:c.function.name,input:input as Record<string,unknown>});
        pendentes.add(c.id);vistos.add(c.id);
      }
    }
    if(!blocos.length)falhar();saida.push({role:m.role as 'user'|'assistant',content:blocos});
  }
  if(pendentes.size||!saida.length||saida[0].role!=='user')falhar();return saida;
}
const rotulo=(v:unknown)=>typeof v==='string'&&/^[a-z_]{1,40}$/.test(v)?v:'outro';
/** Só o formato de uma resposta que a leitura recusou: motivo de parada, categoria
 * da recusa de segurança e tipos de bloco (até 10). Nenhum texto do cliente ou da IA. */
export function formatoRespostaAnthropic(r:Record<string,unknown>){
  const parada=r.stop_reason===undefined||r.stop_reason===null?undefined:rotulo(r.stop_reason);
  const d=r.stop_details,categoria=parada==='refusal'&&d&&typeof d==='object'&&!Array.isArray(d)?(d as Record<string,unknown>).category:undefined;
  const tipos=Array.isArray(r.content)?r.content.map(b=>b&&typeof b==='object'&&!Array.isArray(b)?rotulo((b as Record<string,unknown>).type):'outro'):undefined;
  const blocos=tipos&&(tipos.length?tipos.slice(0,10).join(',')+(tipos.length>10?',mais':''):'nenhum');
  return {...(parada?{paradaMotivo:parada}:{}),...(typeof categoria==='string'?{recusaCategoria:rotulo(categoria)}:{}),...(blocos?{blocos}:{})};
}
/** Modelos que garantem o formato da resposta por esquema. Nos demais, o contrato
 * do texto e a leitura do adaptador continuam valendo. */
const garanteFormato=(modelo:string)=>/^claude-(?:(?:opus|sonnet|haiku|fable|mythos)-5|opus-4-8|haiku-4-5)(?:-|$)/.test(modelo);
/** Adaptador nativo Anthropic para o contrato de ferramentas da origem.
 * Não executa ferramentas, não grava mensagens, não chama WhatsApp e não registra conteúdo.
 * Habilitação separada; falha/truncamento devem ser tratados pelo processador sem bloquear humano.
 */
export async function responderAnthropicIA(pedido: PedidoIADireta,fetchImpl: typeof fetch=fetch):Promise<RespostaIADireta> {
  validarPedidoIA(pedido,'anthropic');
  if(pedido.mensagens.some(m=>m.continuidade))throw Error('IA_PEDIDO_INVALIDO');
  let body: string;
  try {
    const nomes=new Set<string>();
    const tools=pedido.ferramentas?.map(f=>{
      if(f.type!=='function'||!ferramentasConhecidas.has(f.function.name)||nomes.has(f.function.name)||
        f.function.description.length>8000||f.function.parameters.type!=='object')falhar();
      nomes.add(f.function.name);return {name:f.function.name,description:f.function.description,input_schema:f.function.parameters};
    });
    if(tools&&tools.length>8)falhar();
    const mensagens=converterMensagens(pedido.mensagens);
    if(pedido.imagem) {
      const i=pedido.imagem;
      if(!['image/jpeg','image/png','image/webp','image/gif'].includes(i.mime)||typeof i.base64!=='string'||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(i.base64)||i.base64.length%4!==0||Buffer.byteLength(i.base64,'base64')>2*1024*1024)falhar();
      const ultima=mensagens.at(-1);
      if(!ultima)throw Error('IA_RESPOSTA_INVALIDA');
      if(ultima.role!=='user'||ultima.content.some(b=>b.type!=='text'))falhar();
      // Apenas bytes previamente autorizados/preservados; não há fetch de URL
      // fornecida pelo cliente nem acesso do provedor aos buckets autenticados.
      ultima.content=[{type:'image',source:{type:'base64',media_type:i.mime,data:i.base64}},...ultima.content];
    }
    // Modelos que pensam por padrão vêm com o pensamento desligado; o esforço só
    // vai para quem aceita.
    const perfil=perfilModeloIA('anthropic',pedido.modelo);
    if(pedido.esforco!==undefined&&!ESFORCOS_IA.includes(pedido.esforco))falhar();
    const saida={...(pedido.esquema&&garanteFormato(pedido.modelo)?{format:{type:'json_schema',schema:pedido.esquema}}:{}),...(perfil&&pedido.esforco?{effort:ESFORCO_API[pedido.esforco]}:{})};
    // A parte fixa (instruções, site, regras) vai num bloco com cache: da segunda
    // chamada em diante ela custa uma fração do preço. O que muda por mensagem vem depois.
    const corte=pedido.sistemaCacheAte;
    const sistema=corte?[{type:'text',text:pedido.sistema.slice(0,corte),cache_control:{type:'ephemeral'}},{type:'text',text:pedido.sistema.slice(corte)}]:pedido.sistema;
    body=JSON.stringify({model:pedido.modelo,max_tokens:pedido.maxTokens,system:sistema,
      messages:mensagens,...(tools?.length?{tools}: {}),...(perfil?{thinking:perfil.pensamento}:{}),...(Object.keys(saida).length?{output_config:saida}:{})});
    if(Buffer.byteLength(body)>(pedido.imagem||pedido.mensagens.some(m=>m.imagem)?4*1024*1024:512*1024))falhar();
  } catch {throw new Error('IA_PEDIDO_INVALIDO');}
  return postJsonIA<RespostaIADireta>(pedido,'anthropic','https://api.anthropic.com/v1/messages',{'x-api-key':pedido.chave,'anthropic-version':'2023-06-01'},JSON.parse(body),fetchImpl,(resposta,requestId)=>{
   // Qualquer recusa da leitura sai com o formato da resposta, para o motivo ficar registrado.
   try{
    if(!resposta||typeof resposta!=='object'||!('content' in resposta)||!Array.isArray(resposta.content))falhar();
    const nativa=resposta as {content: unknown[];stop_reason?: unknown};
    if(!['end_turn','tool_use','max_tokens'].includes(String(nativa.stop_reason)))falhar();
    const textos: string[]=[];const chamadas: Chamada[]=[];const ids=new Set<string>();
    for(const b of nativa.content) {
      if(!b||typeof b!=='object'||!('type' in b))falhar();
      const bloco=b as Record<string,unknown>;
      if(bloco.type==='text'&&typeof bloco.text==='string')textos.push(bloco.text);
      // Notas de progresso entre ferramentas (pensamento desligado) não são resposta.
      else if(perfilModeloIA('anthropic',pedido.modelo)&&(bloco.type==='thinking'||bloco.type==='redacted_thinking'))continue;
      else if(bloco.type==='tool_use'&&typeof bloco.id==='string'&&identificador.test(bloco.id)&&!ids.has(bloco.id)&&
        typeof bloco.name==='string'&&pedido.ferramentas?.some(f=>f.function.name===bloco.name)&&
        bloco.input&&typeof bloco.input==='object'&&!Array.isArray(bloco.input)) {
        const chamada:Chamada={id:bloco.id,type:'function',function:{name:bloco.name,arguments:JSON.stringify(bloco.input)}};
        conferirChamadaRespostaIA(pedido,chamada,ids);chamadas.push(chamada);
      } else falhar();
    }
    if(chamadas.length>5||(!textos.length&&!chamadas.length)||(nativa.stop_reason==='tool_use'&&!chamadas.length))falhar();
    const consumo=lerConsumoIA('anthropic',resposta,requestId);
    return {conteudo:textos.join('\n'),chamadas,truncada:nativa.stop_reason==='max_tokens',modelo:pedido.modelo,provedor:'anthropic',consumo};
   }catch{throw new RespostaForaDoFormatoIA(formatoRespostaAnthropic(resposta));}
  });
}
