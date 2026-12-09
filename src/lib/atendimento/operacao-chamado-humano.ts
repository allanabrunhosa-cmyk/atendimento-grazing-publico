import 'server-only';
import {ROTULOS_VETO} from './vetos-rotulos';
import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {RepositorioOperacaoPg} from './operacao-repositorio-pg';
import type {IdentidadeOperacao} from './operacao-tipos';
import type {IntencaoOperacao} from './operacao-envio';
import type {TarefaIA} from './ia-orquestrador';
import {modeloTextoSuportadoOperacao,variaveisModeloOperacao} from './operacao-modelos';

/** Passagem para humano: quando a Donatella abre um caso de apoio, a conversa
 * ganha um chamado para o Comercial ou o Suporte. O plantão da equipe recebe um
 * aviso por WhatsApp na hora; sem ninguém assumir, um novo aviso aos 15 minutos
 * e a escalada ao gestor aos 30. Assumir ou encerrar a conversa fecha o chamado. */
export type EquipeChamado='comercial'|'suporte';
export type EtapaAvisoChamado='aviso'|'reaviso'|'escalada';
export type DestinoAvisoChamado=EquipeChamado|'gestor';
export type ConfiguracaoChamados={habilitado:boolean;modeloNome:string;telefones:{comercial:string;suporte:string;gestor:string}};

export const CHAVE_CONFIGURACAO_CHAMADOS='chamados_humano';
export const REAVISO_CHAMADO_MS=15*60000;
export const ESCALADA_CHAMADO_MS=30*60000;
/** Avisos só para chamados recentes; um chamado antigo, sem dono, expira. */
export const LIMITE_AVISOS_CHAMADO_MS=12*3600000;
export const VALIDADE_CHAMADO_MS=24*3600000;
export const NOMES_EQUIPE_CHAMADO:Record<EquipeChamado,string>={comercial:'Comercial',suporte:'Suporte'};
const NOMES_CONTATO_PLANTAO:Record<DestinoAvisoChamado,string>={comercial:'Plantão Comercial',suporte:'Plantão Suporte',gestor:'Gestor do plantão'};
export const CONFIGURACAO_CHAMADOS_PADRAO:ConfiguracaoChamados={habilitado:false,modeloNome:'',telefones:{comercial:'',suporte:'',gestor:''}};

/** Só dígitos com DDI. Brasil: DDD + celular de 9 dígitos (começa com 9) ou fixo de 8 (começa de 2 a 5). */
export const telefoneChamadoValido=(s:string)=>s.startsWith('55')&&s.length<=13?/^55[1-9]{2}(?:9\d{8}|[2-5]\d{7})$/.test(s):/^\d{10,15}$/.test(s);
/** O WhatsApp entrega o celular brasileiro de contas antigas sem o nono dígito
 * (wa_id de 12 dígitos). Forma canônica para comparar: sem o 9 depois do DDD. Só vale
 * para celular cujo número antigo começava de 6 a 9; fixo (2 a 5) nunca muda. */
export const telefoneCanonico=(s:string)=>s.replace(/^55(\d{2})9([6-9]\d{7})$/,'55$1$2');
export const mesmoTelefone=(a:string,b:string)=>!!a&&!!b&&telefoneCanonico(a)===telefoneCanonico(b);
/** As grafias de um celular brasileiro, com e sem o nono dígito; outros números ficam como estão. */
export function variantesTelefone(s:string){const c=telefoneCanonico(s),m=/^55(\d{2})([6-9]\d{7})$/.exec(c);return [...new Set([s,c,...(m?[`55${m[1]}9${m[2]}`]:[])])];}
/** A mesma forma canônica dentro do SQL. */
export const telefoneCanonicoSql=(expressao:string)=>`regexp_replace(${expressao},'^55([0-9]{2})9([6-9][0-9]{7})$','55\\1\\2')`;
const nomeModeloValido=(s:string)=>/^[a-z0-9_]{1,180}$/.test(s);
/** Lê a configuração salva sem confiar no formato; o que faltar fica vazio. */
export function lerConfiguracaoChamados(v:unknown):ConfiguracaoChamados{
 const o=v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
 const t=o.telefones&&typeof o.telefones==='object'&&!Array.isArray(o.telefones)?o.telefones as Record<string,unknown>:{};
 const tel=(x:unknown)=>typeof x==='string'&&telefoneChamadoValido(x)?x:'';
 return {habilitado:o.habilitado===true,modeloNome:typeof o.modeloNome==='string'&&nomeModeloValido(o.modeloNome)?o.modeloNome:'',telefones:{comercial:tel(t.comercial),suporte:tel(t.suporte),gestor:tel(t.gestor)}};
}
/** O painel envia exatamente estes campos. Ligar exige template e os dois plantões;
 * o gestor é opcional (sem ele, não há escalada). */
export function validarConfiguracaoChamados(v:unknown):asserts v is ConfiguracaoChamados{
 const o=v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
 if(!o||Object.keys(o).sort().join()!=='habilitado,modeloNome,telefones'||typeof o.habilitado!=='boolean'||typeof o.modeloNome!=='string'||o.modeloNome&&!nomeModeloValido(o.modeloNome))throw Error('OPERACAO_CHAMADOS_INVALIDO');
 const t=o.telefones&&typeof o.telefones==='object'&&!Array.isArray(o.telefones)?o.telefones as Record<string,unknown>:null;
 if(!t||Object.keys(t).sort().join()!=='comercial,gestor,suporte'||Object.values(t).some(x=>typeof x!=='string'||x!==''&&!telefoneChamadoValido(x)))throw Error('OPERACAO_CHAMADOS_INVALIDO');
 if(o.habilitado&&(!o.modeloNome||!t.comercial||!t.suporte))throw Error('OPERACAO_CHAMADOS_INCOMPLETO_INVALIDO');
}
const configuracaoAvisos=(c:ConfiguracaoChamados)=>c.habilitado&&nomeModeloValido(c.modeloNome)&&telefoneChamadoValido(c.telefones.comercial)&&telefoneChamadoValido(c.telefones.suporte);

/** Comercial: venda, orçamento e quem não consegue pedir pelo site. Suporte:
 * pedido, alergia, reclamação ou cliente com pedido em andamento. O resto,
 * incluindo dúvida sem resposta, vai para o Comercial. */
export function equipeDoChamado(p:{motivo:string;tema:TarefaIA['tema'];pedidoEmAndamento:boolean}):EquipeChamado{
 if(['PEDIDO_CORPORATIVO','ORCAMENTO','DIFICULDADE_NO_SITE'].includes(p.motivo))return 'comercial';
 if(['pedido','alergia','excecao'].includes(p.tema)||p.pedidoEmAndamento)return 'suporte';
 return 'comercial';
}
const ROTULOS_MOTIVO:Record<string,string>={PEDIDO_CORPORATIVO:'Pedido corporativo',ORCAMENTO:'Orçamento',DIFICULDADE_NO_SITE:'Não consegue pedir pelo site',HUMANO_SOLICITADO:'Cliente pediu um atendente',REVISAO_HUMANA_OBRIGATORIA:'Precisa de revisão humana',FONTES_CONFLITANTES:'Informações em conflito',PROVEDOR_SOLICITOU_APOIO:'A Donatella pediu ajuda',MIDIA_SEM_EVIDENCIA_CONFIAVEL:'Mídia que ela não conseguiu ler',ALERGIA:'Alergia ou restrição alimentar',RECLAMACAO:'Reclamação'};
export function rotuloMotivoChamado(motivo:string){return ROTULOS_MOTIVO[motivo]??ROTULOS_VETO[motivo]??(motivo.includes('INDISPONIVEL')?'Ferramenta fora do ar':'Dúvida sem resposta');}
/** Texto de uma linha para variável de template: a Meta recusa quebra de linha,
 * tabulação e mais de quatro espaços seguidos. */
export function linhaVariavelChamado(s:string,limite:number){const t=s.replace(/\s+/g,' ').trim();return t.length>limite?t.slice(0,limite-1).trimEnd()+'…':t;}
export function resumoChamado(motivo:string,pergunta:string){const r=rotuloMotivoChamado(motivo),p=linhaVariavelChamado(pergunta,240);return linhaVariavelChamado(p?`${r}: “${p}”`:r,300);}

/** A etapa que cabe agora a um chamado aberto. Primeiro o plantão da equipe
 * recebe um aviso; aos 15 min, um novo aviso; aos 30, o gestor. Uma etapa
 * perdida (serviço parado) não gera rajada: só a etapa atual sai. */
export function etapaDevidaChamado(p:{idadeMs:number;etapas:EtapaAvisoChamado[]}):EtapaAvisoChamado|null{
 if(p.idadeMs<0||p.idadeMs>=LIMITE_AVISOS_CHAMADO_MS)return null;
 const feitas=new Set(p.etapas),equipeAvisada=feitas.has('aviso')||feitas.has('reaviso');
 if(!equipeAvisada)return p.idadeMs>=REAVISO_CHAMADO_MS?'reaviso':'aviso';
 if(p.idadeMs>=ESCALADA_CHAMADO_MS&&!feitas.has('escalada'))return 'escalada';
 if(p.idadeMs>=REAVISO_CHAMADO_MS&&!feitas.has('reaviso')&&!feitas.has('escalada'))return 'reaviso';
 return null;
}
/** O template aprovado pode ter zero ou três variáveis (equipe, cliente, motivo). */
export function variaveisAvisoChamado(componentes:unknown,p:{etapa:EtapaAvisoChamado;equipe:EquipeChamado;cliente:string;resumo:string}):string[]|null{
 if(!modeloTextoSuportadoOperacao(componentes))return null;
 const n=variaveisModeloOperacao(componentes).length;
 if(n===0)return [];
 if(n!==3)return null;
 const equipe=NOMES_EQUIPE_CHAMADO[p.equipe]+(p.etapa==='reaviso'?' (novo aviso, 15 min sem resposta)':p.etapa==='escalada'?' (30 min sem ninguém assumir)':'');
 return [linhaVariavelChamado(equipe,120),linhaVariavelChamado(p.cliente||'Cliente sem nome',120),linhaVariavelChamado(p.resumo,300)];
}

function canonico(v:unknown):unknown{if(Array.isArray(v))return v.map(canonico);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonico((v as Record<string,unknown>)[k])]));return v;}
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(canonico(v))).digest('hex');
function idEstavel(s:string){const h=hash(s);return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;}

export async function tabelasChamadosTx(tx:PoolClient){return (await tx.query<{existe:boolean}>("SELECT to_regclass('atendimento_operacao.chamado_humano') IS NOT NULL AND to_regclass('atendimento_operacao.chamado_aviso') IS NOT NULL existe")).rows[0]?.existe===true;}
export async function configuracaoChamadosTx(tx:PoolClient,lock=false){
 const r=(await tx.query<{conteudo:unknown;versao:string}>(`SELECT conteudo,versao FROM atendimento_operacao.configuracao WHERE chave=$1${lock?' FOR SHARE':''}`,[CHAVE_CONFIGURACAO_CHAMADOS])).rows[0];
 return {configuracao:lerConfiguracaoChamados(r?.conteudo),versao:Number(r?.versao??0)};
}
export async function modeloAprovadoTx(tx:PoolClient,nome:string){
 const r=await tx.query<{id:string;nome:string;idioma:string;estado:string;componentes:unknown}>("SELECT id,nome,idioma,estado,componentes FROM atendimento_operacao.modelo WHERE nome=$1 AND estado='APPROVED'",[nome]);
 return r.rows.length===1?r.rows[0]:null;
}

/** Abre o chamado na mesma transação que confirma o caso. Repetir o mesmo caso,
 * ou chamar de novo numa conversa com chamado aberto, não abre outro. */
export async function abrirChamadoTx(tx:PoolClient,t:TarefaIA,casoId:string,motivo:string){
 if(!await tabelasChamadosTx(tx))return null;
 const pedido=await tx.query("SELECT 1 FROM atendimento_operacao.woo_pedido w WHERE w.contato_id=$1 AND (w.status IN ('pending','processing','on-hold') OR w.status='completed' AND w.atualizado_em>now()-interval '3 days') LIMIT 1",[t.clienteId]);
 const equipe=equipeDoChamado({motivo,tema:t.tema,pedidoEmAndamento:!!pedido.rowCount});
 const sigla=/^[A-Z_]{1,100}$/.test(motivo)?motivo:'FONTE_INSUFICIENTE';
 const r=await tx.query<{id:string}>(`INSERT INTO atendimento_operacao.chamado_humano(id,empresa_id,conversa_id,caso_id,tarefa_id,equipe,motivo,resumo) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING id`,[idEstavel('chamado-humano:'+t.empresaId+':'+casoId),t.empresaId,t.conversaId,casoId,t.id,equipe,sigla,resumoChamado(sigla,t.pergunta)]);
 return r.rows[0]?{id:r.rows[0].id,equipe}:null;
}

type LinhaChamado={id:string;empresa_id:string;conversa_id:string;equipe:EquipeChamado;motivo:string;resumo:string;aberto_em:Date;etapas:EtapaAvisoChamado[]|null};
/** Fecha os chamados cuja conversa saiu da IA (assumida ou encerrada) e expira
 * os abertos há mais de 24 h. Devolve quantos mudaram. */
export async function fecharChamadosTx(tx:PoolClient,empresaId:string){
 const fechados=await tx.query(`UPDATE atendimento_operacao.chamado_humano h SET estado=CASE WHEN v.estado='encerrada' THEN 'encerrado' ELSE 'assumido' END,resolvido_em=now(),atualizado_em=now() FROM atendimento_operacao.conversa v WHERE v.id=h.conversa_id AND h.empresa_id=$1 AND h.estado='aberto' AND v.estado<>'ia'`,[empresaId]);
 const expirados=await tx.query(`UPDATE atendimento_operacao.chamado_humano SET estado='expirado',resolvido_em=now(),atualizado_em=now() WHERE empresa_id=$1 AND estado='aberto' AND aberto_em<=now()-make_interval(secs=>$2)`,[empresaId,VALIDADE_CHAMADO_MS/1000]);
 return (fechados.rowCount??0)+(expirados.rowCount??0);
}

const INTERNOS={chamado_humano:{prefixo:'chamado',tags:['interno','plantao'],notas:'Contato interno dos avisos de chamado da Donatella.',codigo:'PLANTAO'},duvida_consultor:{prefixo:'duvida',tags:['interno','consultor'],notas:'Contato interno das dúvidas da Donatella para o consultor.',codigo:'CONSULTOR'}} as const;
/** Contato e conversa interna de um celular da equipe (plantão ou consultor). Usa o
 * mesmo contato que o WhatsApp usaria para o número: a resposta no celular cai na
 * mesma conversa, sem conflito de identidade na entrada. Um contato comum com esse
 * telefone exato é reaproveitado. */
export async function destinoInternoTx(repo:RepositorioOperacaoPg,tx:PoolClient,i:IdentidadeOperacao,p:{telefone:string;nome:string;destinatario:keyof typeof INTERNOS;ficticia:boolean;empresaId:string}):Promise<{conversaId:string;versao:number;ultimaClienteEm:Date|null}|{bloqueio:string}>{
 const d=INTERNOS[p.destinatario],numero=repo.canalWhatsApp?.numeroId;
 if(typeof numero!=='string'||!/^\d{5,25}$/.test(numero))return {bloqueio:'CANAL_WHATSAPP_INDISPONIVEL'};
 if(!telefoneChamadoValido(p.telefone))return {bloqueio:`CONFIGURACAO_${d.codigo}_INCOMPLETA`};
 const identidade=`whatsapp:${numero}:${p.telefone}`,identidades=variantesTelefone(p.telefone).map(t=>`whatsapp:${numero}:${t}`);
 await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`whatsapp:${numero}:${telefoneCanonico(p.telefone)}`]);
 // Com e sem o nono dígito: vale o contato de onde a pessoa de fato escreve (o wa_id),
 // para a resposta dela cair na mesma conversa da pergunta. Sem resposta ainda, o cadastrado.
 let contatoId=(await tx.query<{id:string}>(`SELECT c.id FROM atendimento_operacao.contato c LEFT JOIN LATERAL (SELECT max(v.ultima_cliente_em) u FROM atendimento_operacao.conversa v WHERE v.contato_id=c.id AND v.ficticia=$2) x ON true WHERE c.identidade_canal=ANY($1::text[]) ORDER BY x.u DESC NULLS LAST,(c.identidade_canal=$3) DESC,c.id LIMIT 1`,[identidades,p.ficticia,identidade])).rows[0]?.id;
 if(!contatoId){
  const porId=new Map<string,{id:string;identidade_canal:string|null}>();
  for(const t of variantesTelefone(p.telefone))for(const x of await repo.contatosTelefoneExatoTx(tx,t))porId.set(x.id,x);
  const iguais=[...porId.values()];
  if(iguais.length>1||iguais.some(x=>x.identidade_canal!==null))return {bloqueio:`DESTINATARIO_${d.codigo}_CONFLITO`};
  if(iguais.length){contatoId=iguais[0].id;await tx.query('UPDATE atendimento_operacao.contato SET identidade_canal=$2,versao=versao+1,atualizada_em=now() WHERE id=$1',[contatoId,identidade]);}
  else{contatoId=idEstavel(`contato-${d.prefixo}:`+identidade);await tx.query("INSERT INTO atendimento_operacao.contato(id,nome,telefone,identidade_canal,tags,notas,memoria) VALUES($1,$2,$3,$4,$5::text[],$6,$7::jsonb)",[contatoId,p.nome,p.telefone,identidade,d.tags,d.notas,JSON.stringify({destinatarioInterno:p.destinatario,empresaId:p.empresaId})]);}
 }
 let interno=(await tx.query<Record<string,unknown>>(`SELECT * FROM atendimento_operacao.conversa WHERE contato_id=$1 AND ficticia=$2 ORDER BY (estado<>'encerrada') DESC,ultima_mensagem_em DESC NULLS LAST,criada_em DESC,id DESC LIMIT 1 FOR UPDATE`,[contatoId,p.ficticia])).rows[0];
 if(!interno)interno=(await tx.query<Record<string,unknown>>("INSERT INTO atendimento_operacao.conversa(id,contato_id,estado,fila,ficticia) VALUES($1,$2,'ia','apoio_interno',$3) RETURNING *",[idEstavel(`conversa-${d.prefixo}:`+identidade+':'+p.ficticia),contatoId,p.ficticia])).rows[0];
 else if(interno.estado==='encerrada')interno=await repo.reabrirRepresentanteTx(tx,interno,i,'ia',null);
 else if(interno.estado!=='ia')return {bloqueio:`CONVERSA_${d.codigo}_COM_ATENDENTE`};
 return {conversaId:String(interno.id),versao:Number(interno.versao),ultimaClienteEm:interno.ultima_cliente_em instanceof Date?interno.ultima_cliente_em:null};
}

export type ResultadoChamados={estado:'chamados_desarmados'}|{estado:'sem_chamado'}|{estado:'chamado_aviso_enfileirado';intencaoId:string;etapa:EtapaAvisoChamado}|{estado:'chamado_aviso_sem_destino';etapa:EtapaAvisoChamado}|{estado:'chamado_aviso_bloqueado';codigo:string};
/** Uma etapa por rodada do worker. A intenção sai pela fila comum de envio e é
 * conferida de novo por validarEnvioChamadoTx imediatamente antes do POST. */
export async function processarChamados(repo:RepositorioOperacaoPg,i:IdentidadeOperacao,empresaId:string):Promise<ResultadoChamados>{
 return repo.transacao(async tx=>{
  if(!await tabelasChamadosTx(tx))return {estado:'chamados_desarmados'};
  await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['chamados-humano:'+empresaId]);
  if(await fecharChamadosTx(tx,empresaId))await repo.notificarChat(tx);
  const {configuracao:cfg}=await configuracaoChamadosTx(tx,true);
  if(!cfg.habilitado)return {estado:'chamados_desarmados'};
  const agente=(await tx.query("SELECT conteudo FROM atendimento_operacao.configuracao WHERE chave='agente' FOR SHARE")).rows[0]?.conteudo;
  if(!agente||agente.modo!=='automatico'||!agente.autoridadeAutomatica||!await repo.autorizar(i,'atender',tx))return {estado:'chamados_desarmados'};
  const abertos=(await tx.query<LinhaChamado>(`SELECT h.id,h.empresa_id,h.conversa_id,h.equipe,h.motivo,h.resumo,h.aberto_em,array_agg(a.etapa) FILTER (WHERE a.etapa IS NOT NULL) etapas FROM atendimento_operacao.chamado_humano h LEFT JOIN atendimento_operacao.chamado_aviso a ON a.chamado_id=h.id WHERE h.empresa_id=$1 AND h.estado='aberto' AND h.aberto_em>now()-make_interval(secs=>$2) GROUP BY h.id ORDER BY h.aberto_em,h.id LIMIT 50`,[empresaId,LIMITE_AVISOS_CHAMADO_MS/1000])).rows;
  const agora=Date.now();
  const alvo=abertos.map(h=>({h,etapa:etapaDevidaChamado({idadeMs:agora-new Date(h.aberto_em).getTime(),etapas:h.etapas??[]})})).find(x=>x.etapa);
  if(!alvo||!alvo.etapa)return {estado:'sem_chamado'};
  const {h,etapa}=alvo;
  const c=(await tx.query<{estado:string;ficticia:boolean;nome:string}>('SELECT v.estado,v.ficticia,ct.nome FROM atendimento_operacao.chamado_humano x JOIN atendimento_operacao.conversa v ON v.id=x.conversa_id JOIN atendimento_operacao.contato ct ON ct.id=v.contato_id WHERE x.id=$1 AND x.estado=\'aberto\' FOR UPDATE OF x',[h.id])).rows[0];
  if(!c||c.estado!=='ia')return {estado:'sem_chamado'};
  if(repo.modo()!=='operacao'&&!c.ficticia)return {estado:'chamados_desarmados'};
  const destino:DestinoAvisoChamado=etapa==='escalada'?'gestor':h.equipe;
  if(destino==='gestor'&&!telefoneChamadoValido(cfg.telefones.gestor)){
   await tx.query("INSERT INTO atendimento_operacao.chamado_aviso(id,chamado_id,etapa,destino,estado) VALUES($1,$2,$3,'gestor','sem_destino') ON CONFLICT(chamado_id,etapa) DO NOTHING",[idEstavel('chamado-aviso:'+h.id+':'+etapa),h.id,etapa]);
   return {estado:'chamado_aviso_sem_destino',etapa};
  }
  if(!configuracaoAvisos(cfg))return {estado:'chamado_aviso_bloqueado',codigo:'CONFIGURACAO_PLANTAO_INCOMPLETA'};
  const modelo=await modeloAprovadoTx(tx,cfg.modeloNome);if(!modelo)return {estado:'chamado_aviso_bloqueado',codigo:'MODELO_PLANTAO_NAO_APROVADO'};
  const variaveis=variaveisAvisoChamado(modelo.componentes,{etapa,equipe:h.equipe,cliente:c.nome,resumo:h.resumo});if(!variaveis)return {estado:'chamado_aviso_bloqueado',codigo:'MODELO_PLANTAO_INCOMPATIVEL'};
  const alvoInterno=await destinoInternoTx(repo,tx,i,{telefone:cfg.telefones[destino],nome:NOMES_CONTATO_PLANTAO[destino],destinatario:'chamado_humano',ficticia:c.ficticia,empresaId});
  if('bloqueio' in alvoInterno)return {estado:'chamado_aviso_bloqueado',codigo:alvoInterno.bloqueio};
  const envio=await repo.enfileirarTx(tx,i,{conversaId:alvoInterno.conversaId,versao:alvoInterno.versao,idempotencia:idEstavel('envio-chamado:'+h.id+':'+etapa),tipo:'template',modeloId:modelo.id,variaveis},'ia');
  await tx.query("INSERT INTO atendimento_operacao.chamado_aviso(id,chamado_id,etapa,destino,estado,intencao_id,config_hash,modelo_hash,variaveis) VALUES($1,$2,$3,$4,'enfileirado',$5,$6,$7,$8::jsonb)",[idEstavel('chamado-aviso:'+h.id+':'+etapa),h.id,etapa,destino,envio.id,hash(cfg),hash(modelo),JSON.stringify(variaveis)]);
  await repo.auditar(tx,i,h.id,'chamado_'+etapa+'_enfileirar',1);
  return {estado:'chamado_aviso_enfileirado',intencaoId:envio.id,etapa};
 });
}

/** null: a intenção não é aviso de chamado. false: não deve sair (chamado já
 * assumido, configuração ou template mudaram, destino divergente). */
export async function validarEnvioChamadoTx(tx:PoolClient,p:IntencaoOperacao,empresaId:string):Promise<boolean|null>{
 if(!await tabelasChamadosTx(tx))return null;
 const a=(await tx.query<{chamado_id:string;etapa:EtapaAvisoChamado;destino:DestinoAvisoChamado;config_hash:string;modelo_hash:string;variaveis:string[];estado:string;empresa_id:string;conversa_estado:string}>(`SELECT a.chamado_id,a.etapa,a.destino,a.config_hash,a.modelo_hash,a.variaveis,h.estado,h.empresa_id,v.estado conversa_estado FROM atendimento_operacao.chamado_aviso a JOIN atendimento_operacao.chamado_humano h ON h.id=a.chamado_id JOIN atendimento_operacao.conversa v ON v.id=h.conversa_id WHERE a.intencao_id=$1`,[p.id])).rows[0];
 if(!a)return null;
 if(a.empresa_id!==empresaId||a.estado!=='aberto'||a.conversa_estado!=='ia')return false;
 const {configuracao:cfg}=await configuracaoChamadosTx(tx);
 if(!configuracaoAvisos(cfg)||hash(cfg)!==a.config_hash||p.conteudo.tipo!=='template'||!mesmoTelefone(String(p.conteudo.telefone??''),cfg.telefones[a.destino])||hash(p.conteudo.variaveis)!==hash(a.variaveis))return false;
 const m=await modeloAprovadoTx(tx,cfg.modeloNome);if(!m||m.id!==p.conteudo.modeloId||hash(m)!==a.modelo_hash)return false;
 const c=(await tx.query<{telefone:string}>('SELECT c.telefone FROM atendimento_operacao.conversa v JOIN atendimento_operacao.contato c ON c.id=v.contato_id WHERE v.id=$1',[p.conversa_id])).rows[0];
 return !!c&&mesmoTelefone(c.telefone,cfg.telefones[a.destino]);
}

export type ChamadoAberto={id:string;conversaId:string;nome:string;equipe:EquipeChamado;motivo:string;resumo:string;abertoEm:string;avisos:{etapa:EtapaAvisoChamado;destino:DestinoAvisoChamado;estado:string;em:string}[]};
/** Chamados abertos para a faixa do painel. Sem as tabelas, a lista é vazia. */
export async function listarChamadosAbertosTx(tx:PoolClient,empresaId:string):Promise<ChamadoAberto[]>{
 if(!await tabelasChamadosTx(tx))return [];
 const r=await tx.query<{id:string;conversa_id:string;nome:string;equipe:EquipeChamado;motivo:string;resumo:string;aberto_em:Date;avisos:{etapa:EtapaAvisoChamado;destino:DestinoAvisoChamado;estado:string;em:string}[]|null}>(`SELECT h.id,h.conversa_id,ct.nome,h.equipe,h.motivo,h.resumo,h.aberto_em,(SELECT jsonb_agg(jsonb_build_object('etapa',a.etapa,'destino',a.destino,'estado',a.estado,'em',a.criado_em) ORDER BY a.criado_em) FROM atendimento_operacao.chamado_aviso a WHERE a.chamado_id=h.id) avisos FROM atendimento_operacao.chamado_humano h JOIN atendimento_operacao.conversa v ON v.id=h.conversa_id JOIN atendimento_operacao.contato ct ON ct.id=v.contato_id WHERE h.empresa_id=$1 AND h.estado='aberto' AND v.estado='ia' ORDER BY h.aberto_em,h.id LIMIT 100`,[empresaId]);
 return r.rows.map(v=>({id:v.id,conversaId:v.conversa_id,nome:v.nome,equipe:v.equipe,motivo:v.motivo,resumo:v.resumo,abertoEm:new Date(v.aberto_em).toISOString(),avisos:v.avisos??[]}));
}
/** Estado do plantão para o cartão de configuração: o que falta e o último resultado. */
export async function observarChamadosTx(tx:PoolClient,empresaId:string){
 const {configuracao:cfg,versao}=await configuracaoChamadosTx(tx),tabelas=await tabelasChamadosTx(tx),m=cfg.modeloNome?await modeloAprovadoTx(tx,cfg.modeloNome):null;
 const modelos=(await tx.query<{nome:string;categoria:string|null;componentes:unknown}>("SELECT nome,categoria,componentes FROM atendimento_operacao.modelo WHERE estado='APPROVED' ORDER BY nome")).rows.filter(x=>variaveisAvisoChamado(x.componentes,{etapa:'aviso',equipe:'comercial',cliente:'',resumo:''})!==null).map(x=>({nome:x.nome,categoria:x.categoria??null,variaveis:variaveisModeloOperacao(x.componentes).length}));
 const ultimos=tabelas?(await tx.query<{abertos:number;avisos_24h:number;ultimo_aviso_em:Date|null}>(`SELECT (SELECT count(*)::int FROM atendimento_operacao.chamado_humano WHERE empresa_id=$1 AND estado='aberto') abertos,(SELECT count(*)::int FROM atendimento_operacao.chamado_aviso a JOIN atendimento_operacao.chamado_humano h ON h.id=a.chamado_id WHERE h.empresa_id=$1 AND a.estado='enfileirado' AND a.criado_em>now()-interval '24 hours') avisos_24h,(SELECT max(a.criado_em) FROM atendimento_operacao.chamado_aviso a JOIN atendimento_operacao.chamado_humano h ON h.id=a.chamado_id WHERE h.empresa_id=$1 AND a.estado='enfileirado') ultimo_aviso_em`,[empresaId])).rows[0]:null;
 const pendencias:string[]=[];
 if(!tabelas)pendencias.push('O banco ainda não tem as tabelas de chamados (SQL 043).');
 if(!cfg.modeloNome)pendencias.push('Escolha o template do aviso.');else if(!m)pendencias.push('O template escolhido não está aprovado na biblioteca.');else if(variaveisAvisoChamado(m.componentes,{etapa:'aviso',equipe:'comercial',cliente:'',resumo:''})===null)pendencias.push('O template precisa ter 0 ou 3 variáveis (equipe, cliente e motivo).');
 if(!cfg.telefones.comercial)pendencias.push('Informe o celular do plantão Comercial.');
 if(!cfg.telefones.suporte)pendencias.push('Informe o celular do plantão Suporte.');
 return {configuracao:cfg,versao,pronto:pendencias.length===0,pendencias,modelos,abertos:ultimos?.abertos??0,avisos24h:ultimos?.avisos_24h??0,ultimoAvisoEm:ultimos?.ultimo_aviso_em?new Date(ultimos.ultimo_aviso_em).toISOString():null};
}
