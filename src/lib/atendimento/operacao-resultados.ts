/** Contas da aba Resultados. Sem banco e sem rede: recebe os fatos já lidos e
 * devolve o painel. O servidor e o ambiente fictício usam a mesma conta, e a
 * tela usa só os tipos e os rótulos. As regras estão em docs/RESULTADOS.md. */
export const PERIODOS_RESULTADOS={hoje:'Hoje','7d':'7 dias','30d':'30 dias',mes:'Este mês',personalizado:'Personalizado'} as const;
export type PeriodoResultados=keyof typeof PERIODOS_RESULTADOS;
/** No personalizado, as datas são aaaa-mm-dd e os dois dias entram inteiros. */
export type FiltroResultados={periodo:Exclude<PeriodoResultados,'personalizado'>}|{periodo:'personalizado';de:string;ate:string};
export const MAXIMO_DIAS_RESULTADOS=366;

export const CAMINHOS_VENDA={donatella:'Só a Donatella, comprou no site',com_equipe:'Com ajuda da equipe, comprou no site',lancada:'Pedido lançado pela equipe'} as const;
export type CaminhoVenda=keyof typeof CAMINHOS_VENDA;
const ORDEM_CAMINHOS=Object.keys(CAMINHOS_VENDA) as CaminhoVenda[];

export const FAIXAS_ESPERA=[{nome:'Até 5 min',ate:5},{nome:'5 a 15 min',ate:15},{nome:'15 a 30 min',ate:30},{nome:'30 min a 1 h',ate:60},{nome:'Mais de 1 h',ate:Infinity}] as const;
/** Uma conversa conta para a venda quando aconteceu até 7 dias antes da compra. */
export const DIAS_CONVERSA_VENDA=7;
export const META_RESPOSTA_MIN=30;
/** Depois de 24 horas sem resposta, a passagem deixa de ser espera. É a validade do chamado. */
export const LIMITE_ESPERA_MS=24*3600000;
const MAXIMO_MOTIVOS=6,MIN=60000,DIA=24*60*MIN;

export type EquipeResultado='comercial'|'suporte';
/** Datas aaaa-mm-dd. Feriado muda o horário; fechado não tem atendimento. */
export type CalendarioResultados={feriados:readonly string[];fechados:readonly string[]};

export type PassagemResultado={conversaId:string;equipe:EquipeResultado;motivo:string;abertaEm:string;estado:'aberto'|'assumido'|'encerrado'|'expirado';
 /** Primeira mensagem da equipe ao cliente depois da passagem. Assumir a conversa não é resposta. */
 respostaEm:string|null;respondidaPor:string|null;
 /** A Donatella voltou a responder antes da equipe, com a ajuda do consultor. */
 retomadaEm:string|null};
/** Só pedidos que contam como compra. Os contatos são a última mensagem de cada lado antes da compra. */
export type VendaResultado={em:string;valor:string;lancadaPelaEquipe:boolean;contatos:{cliente:string|null;donatella:string|null;equipe:string|null}};
export type FatosResultados={
 /** Desde o início do período ou das últimas 24 horas, o que vier antes. */
 passagens:PassagemResultado[];vendas:VendaResultado[];
 /** A loja ainda está sendo lida: as vendas estão incompletas e não são mostradas. */
 lendoPedidos:boolean;
 /** Conversas com mensagem no período e quem respondeu nelas. */
 conversas:{id:string;donatella:boolean;equipe:boolean}[];
 /** Primeira mensagem do cliente em cada conversa, por dia. */
 chegadas:string[];custoUsd:string;comEquipe:number;orcamentos:{quantidade:number;valor:string};
 /** Quando as passagens começaram a ser registradas. */
 passagensDesde:string|null;
};

export type PainelResultados={
 periodo:PeriodoResultados;
 /** Primeiro e último dia do período, aaaa-mm-dd. */
 de:string;ate:string;inicio:string;atualizadoEm:string;
 agora:{esperando:number;esperaMaisAntigaMin:number|null;comEquipe:number;orcamentos:{quantidade:number;valor:string}};
 vendas:{caminho:CaminhoVenda;quantidade:number;valor:string}[];lendoPedidos:boolean;
 equipe:{respondidas:number;semResposta:number;aguardando:number;retomadas:number;tempoTipicoMin:number|null;dentroDaMeta:number;faixas:number[];pessoas:{nome:string;respostas:number;tempoTipicoMin:number}[];desde:string|null};
 donatella:{conversas:number;semEquipe:number;custoUsd:string;motivos:{nome:string;quantidade:number}[]};
 horas:{aberto:number;fora:number}[];
};

/** São Paulo não tem horário de verão desde 2019, então o fuso é fixo. */
const FUSO_MS=3*3600000;
/** O dia em São Paulo, aaaa-mm-dd. */
export const diaLocal=(ms:number)=>new Date(ms-FUSO_MS).toISOString().slice(0,10);
const inicioDoDia=(dia:string)=>Date.parse(dia+'T00:00:00-03:00');

const dataValida=(s:string)=>{const t=/^\d{4}-\d{2}-\d{2}$/.test(s)?inicioDoDia(s):NaN;return Number.isFinite(t)&&diaLocal(t)===s;};
/** O que há de errado nas datas escolhidas, em texto para a tela. Nulo quando valem. */
export function problemaDatasResultados(de:string,ate:string,agora:Date):string|null{
 if(!dataValida(de)||!dataValida(ate))return 'Escolha a data inicial e a final.';
 if(de>ate)return 'A data inicial precisa vir antes da final.';
 if(ate>diaLocal(agora.getTime()))return 'A data final não pode passar de hoje.';
 return (inicioDoDia(ate)-inicioDoDia(de))/DIA>=MAXIMO_DIAS_RESULTADOS?'Escolha no máximo 1 ano.':null;
}
/** Lê o filtro da rota. O servidor e o ambiente fictício recusam o mesmo. */
export function lerFiltroResultados(q:URLSearchParams,agora:Date):FiltroResultados{
 const periodo=q.get('periodo')??'',de=q.get('de')??'',ate=q.get('ate')??'';
 if(periodo==='personalizado'){if(problemaDatasResultados(de,ate,agora))throw Error('OPERACAO_PERIODO_INVALIDO');return {periodo,de,ate};}
 if(!Object.hasOwn(PERIODOS_RESULTADOS,periodo)||de||ate)throw Error('OPERACAO_PERIODO_INVALIDO');
 return {periodo:periodo as Exclude<PeriodoResultados,'personalizado'>};
}
/** Do começo do primeiro dia até o fim do último, ou até agora se ele for hoje. */
export function intervaloResultados(f:FiltroResultados,agora:Date):{de:string;ate:string;inicio:Date;fim:Date}{
 const hoje=diaLocal(agora.getTime()),ate=f.periodo==='personalizado'?f.ate:hoje;
 const de=f.periodo==='personalizado'?f.de:f.periodo==='mes'?hoje.slice(0,8)+'01':diaLocal(inicioDoDia(hoje)-({hoje:0,'7d':6,'30d':29}[f.periodo])*DIA);
 return {de,ate,inicio:new Date(inicioDoDia(de)),fim:new Date(Math.min(agora.getTime(),inicioDoDia(ate)+DIA-1))};
}

/** Dias sem atendimento, informados pela Grazing. */
const DIAS_FECHADOS=['2026-12-25','2027-01-01','2027-01-02','2027-01-03'];
/** Feriados nacionais. A Sexta-feira Santa cai dois dias antes da Páscoa (regra de Meeus). */
export function feriadosNacionais(ano:number):string[]{
 const a=ano%19,b=Math.floor(ano/100),c=ano%100,h=(19*a+b-Math.floor(b/4)-Math.floor((b-Math.floor((b+8)/25)+1)/3)+15)%30,l=(32+2*(b%4)+2*Math.floor(c/4)-h-c%4)%7,m=Math.floor((a+11*h+22*l)/451),n=h+l-7*m+114;
 const santa=new Date(Date.UTC(ano,Math.floor(n/31)-1,n%31+1)-2*DIA).toISOString().slice(0,10);
 return ['01-01','04-21','05-01','09-07','10-12','11-02','11-15','11-20','12-25'].map(d=>`${ano}-${d}`).concat(santa).sort();
}
export function calendarioGrazing(de:Date,ate:Date):CalendarioResultados{
 const inicio=de.getUTCFullYear();
 return {feriados:Array.from({length:Math.max(0,ate.getUTCFullYear()-inicio)+1},(_,n)=>feriadosNacionais(inicio+n)).flat(),fechados:DIAS_FECHADOS};
}

/** Comercial: segunda a sexta, 8h às 18h. Suporte: segunda a sábado, 8h às 20h; domingo e feriado, 8h às 17h. */
function expediente(equipe:EquipeResultado,dia:string,c:CalendarioResultados):[number,number]|null{
 if(c.fechados.includes(dia))return null;
 const semana=new Date(dia+'T12:00:00Z').getUTCDay(),feriado=c.feriados.includes(dia);
 if(equipe==='comercial')return semana===0||semana===6||feriado?null:[8,18];
 return semana===0||feriado?[8,17]:[8,20];
}
export function equipeAtendendo(equipe:EquipeResultado,em:string,c:CalendarioResultados):boolean{
 const ms=Date.parse(em),dia=diaLocal(ms),e=expediente(equipe,dia,c),hora=(ms-inicioDoDia(dia))/3600000;
 return !!e&&hora>=e[0]&&hora<e[1];
}
/** Minutos de espera contados só dentro do expediente da equipe. */
export function minutosDeEspera(equipe:EquipeResultado,de:string,ate:string,c:CalendarioResultados):number{
 const a=Date.parse(de),b=Date.parse(ate);let total=0;
 for(let inicio=inicioDoDia(diaLocal(a));inicio<b;inicio+=DIA){
  const e=expediente(equipe,diaLocal(inicio),c);if(!e)continue;
  total+=Math.max(0,Math.min(b,inicio+e[1]*3600000)-Math.max(a,inicio+e[0]*3600000));
 }
 return total/MIN;
}

export function situacaoPassagem(p:PassagemResultado,agora:Date):'respondida'|'retomada'|'aguardando'|'sem_resposta'{
 if(p.respostaEm)return 'respondida';
 if(p.retomadaEm)return 'retomada';
 return (p.estado==='aberto'||p.estado==='assumido')&&agora.getTime()-Date.parse(p.abertaEm)<LIMITE_ESPERA_MS?'aguardando':'sem_resposta';
}

/** Nulo quando o atendimento não participou: o cliente comprou no site sem conversar. */
export function caminhoDaVenda(v:VendaResultado):CaminhoVenda|null{
 if(v.lancadaPelaEquipe)return 'lancada';
 const compra=Date.parse(v.em),antes=(s:string|null)=>{const d=s===null?NaN:compra-Date.parse(s);return d>=0&&d<=DIAS_CONVERSA_VENDA*DIA;};
 if(!antes(v.contatos.cliente))return null;
 return antes(v.contatos.equipe)?'com_equipe':antes(v.contatos.donatella)?'donatella':null;
}

const GRUPOS_MOTIVO:Record<string,string>={HUMANO_SOLICITADO:'Cliente pediu uma pessoa',ORCAMENTO:'Orçamento ou empresa',PEDIDO_CORPORATIVO:'Orçamento ou empresa',DIFICULDADE_NO_SITE:'Dificuldade no site',ALERGIA:'Alergia ou restrição',RECLAMACAO:'Reclamação',MIDIA_SEM_EVIDENCIA_CONFIAVEL:'Foto, áudio ou vídeo'};
export function grupoDoMotivo(motivo:string,equipe:EquipeResultado):string{
 if(Object.hasOwn(GRUPOS_MOTIVO,motivo))return GRUPOS_MOTIVO[motivo];
 if(motivo.startsWith('VETO_'))return 'Regra da Grazing';
 if(motivo.includes('INDISPONIVEL'))return 'Falha no sistema';
 return equipe==='suporte'?'Pedido em andamento':'Faltou informação';
}

const centavos=(v:string)=>Math.round(Number(v)*100);
const decimal=(c:number)=>(c/100).toFixed(2);
function mediana(v:number[]):number|null{if(!v.length)return null;const o=[...v].sort((a,b)=>a-b),m=o.length>>1;return Math.round(o.length%2?o[m]:(o[m-1]+o[m])/2);}
function agrupar<T>(v:T[],chave:(x:T)=>string){const g=new Map<string,T[]>();for(const x of v){const k=chave(x),l=g.get(k);if(l)l.push(x);else g.set(k,[x]);}return g;}

function motivosDasPassagens(passagens:PassagemResultado[]){
 const todos=[...agrupar(passagens,p=>grupoDoMotivo(p.motivo,p.equipe))].map(([nome,v])=>({nome,quantidade:v.length})).sort((a,b)=>b.quantidade-a.quantidade||a.nome.localeCompare(b.nome,'pt-BR'));
 if(todos.length<=MAXIMO_MOTIVOS)return todos;
 return [...todos.slice(0,MAXIMO_MOTIVOS-1),{nome:'Outros motivos',quantidade:todos.slice(MAXIMO_MOTIVOS-1).reduce((s,m)=>s+m.quantidade,0)}];
}

export function calcularResultados(f:FatosResultados,o:{filtro:FiltroResultados;agora:Date;calendario:CalendarioResultados}):PainelResultados{
 const {filtro,agora,calendario}=o,{de,ate,inicio,fim}=intervaloResultados(filtro,agora),noPeriodo=(s:string)=>{const t=Date.parse(s);return t>=inicio.getTime()&&t<=fim.getTime();};
 const esperando=f.passagens.filter(p=>situacaoPassagem(p,agora)==='aguardando').map(p=>Math.floor((agora.getTime()-Date.parse(p.abertaEm))/MIN));
 const passagens=f.passagens.filter(p=>noPeriodo(p.abertaEm)),porSituacao=agrupar(passagens,p=>situacaoPassagem(p,agora)),quantas=(s:string)=>porSituacao.get(s)?.length??0;
 const respostas=(porSituacao.get('respondida')??[]).map(p=>({nome:p.respondidaPor??'Sem identificação',min:minutosDeEspera(p.equipe,p.abertaEm,p.respostaEm!,calendario)}));
 const faixas=FAIXAS_ESPERA.map((x,i)=>respostas.filter(r=>r.min<=x.ate&&(i===0||r.min>FAIXAS_ESPERA[i-1].ate)).length);
 const vendas=agrupar(f.vendas.filter(v=>noPeriodo(v.em)),v=>caminhoDaVenda(v)??'');
 const comPassagem=new Set(passagens.map(p=>p.conversaId)),atendidas=f.conversas.filter(c=>c.donatella);
 const horas=Array.from({length:24},()=>({aberto:0,fora:0}));
 for(const c of f.chegadas.filter(noPeriodo))horas[new Date(Date.parse(c)-FUSO_MS).getUTCHours()][equipeAtendendo('comercial',c,calendario)?'aberto':'fora']++;
 return {
  periodo:filtro.periodo,de,ate,inicio:inicio.toISOString(),atualizadoEm:agora.toISOString(),
  agora:{esperando:esperando.length,esperaMaisAntigaMin:esperando.length?Math.max(...esperando):null,comEquipe:f.comEquipe,orcamentos:f.orcamentos},
  vendas:ORDEM_CAMINHOS.map(caminho=>{const v=vendas.get(caminho)??[];return {caminho,quantidade:v.length,valor:decimal(v.reduce((s,x)=>s+centavos(x.valor),0))};}),lendoPedidos:f.lendoPedidos,
  equipe:{respondidas:respostas.length,semResposta:quantas('sem_resposta'),aguardando:quantas('aguardando'),retomadas:quantas('retomada'),tempoTipicoMin:mediana(respostas.map(r=>r.min)),dentroDaMeta:respostas.filter(r=>r.min<=META_RESPOSTA_MIN).length,faixas,
   pessoas:[...agrupar(respostas,r=>r.nome)].map(([nome,v])=>({nome,respostas:v.length,tempoTipicoMin:mediana(v.map(r=>r.min))!})).sort((a,b)=>b.respostas-a.respostas||a.nome.localeCompare(b.nome,'pt-BR')),desde:f.passagensDesde},
  donatella:{conversas:atendidas.length,semEquipe:atendidas.filter(c=>!c.equipe&&!comPassagem.has(c.id)).length,custoUsd:f.custoUsd,motivos:motivosDasPassagens(passagens)},
  horas,
 };
}
