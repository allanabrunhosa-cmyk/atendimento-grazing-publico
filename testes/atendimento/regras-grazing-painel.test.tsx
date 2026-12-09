// @vitest-environment jsdom
import React from 'react';
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import RegrasGrazingDonatella from '../../apps/atendimento-chat-consulta/RegrasGrazing';
import {contarRegras} from '../../apps/atendimento-chat-consulta/area-donatella-dados';
import {criarClienteOperacao,type PermissaoOperacao,type SessaoOperacao} from '../../apps/atendimento-chat-consulta/operacao-api';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json'}});
const PADRAO='Dinheiro\n1. Nunca promete desconto.\n2. Na dúvida, chama a equipe.';
const CIDADES=['São Paulo','Osasco'];
afterEach(()=>{cleanup();});

async function abrir(permissoes:PermissaoOperacao[],inicial:{versao:number;texto:string;cidades?:string[];padrao:boolean}={versao:0,texto:PADRAO,padrao:true}){
 const enviados:{caminho:string;corpo:Record<string,unknown>}[]=[];let regras={cidades:CIDADES,...inicial};
 const buscar=vi.fn<typeof fetch>(async(u,o)=>{const p=new URL(String(u),'https://ensaio.invalid').pathname.replace('/api/atendimento/operacao','');
  if(p==='/sessao')return json({usuario:{id:'ficticio',nome:'Pessoa fictícia',perfilId:'ficticio',permissoes},csrf:'csrf-ficticio',modo:'homologacao',escritasReais:false});
  if(p==='/agente/regras')return json(regras);
  if(p==='/agente/regras/configurar'){const d=JSON.parse(String(o?.body)) as Record<string,unknown>;enviados.push({caminho:p,corpo:d});regras={versao:regras.versao+1,texto:String(d.texto).trim(),cidades:d.cidades as string[],padrao:false};return json({versao:regras.versao});}
  throw Error('Endpoint de ensaio inexistente: '+p);
 });
 const cliente=criarClienteOperacao(buscar,'ensaio'),falhar=vi.fn(),avisar=vi.fn(),sessao=await cliente.sessao() as SessaoOperacao;
 render(<RegrasGrazingDonatella cliente={cliente} sessao={sessao} falhar={falhar} avisar={avisar}/>);
 return {enviados,falhar,avisar,campo:await screen.findByLabelText('Texto das regras') as HTMLTextAreaElement,cidades:screen.getByLabelText('Cidades atendidas') as HTMLTextAreaElement};
}

it('mostra a lista padrão, salva a versão editada e avisa que as próximas respostas já seguem a lista',async()=>{
 const f=await abrir(['ia.visualizar','ia.editar']);
 expect(f.campo.value).toBe(PADRAO);
 expect(screen.getByText(/Lista padrão do sistema, ainda não salva\. Ela já vale para as respostas\./)).toBeTruthy();
 expect(screen.getByText('Ordem de força de cada resposta')).toBeTruthy();
 const salvar=screen.getByRole('button',{name:'Salvar regras'}) as HTMLButtonElement;expect(salvar.disabled).toBe(true);
 fireEvent.change(f.campo,{target:{value:PADRAO+'\n3. Nunca comenta concorrentes.'}});
 expect(salvar.disabled).toBe(false);fireEvent.click(salvar);
 await waitFor(()=>expect(f.avisar).toHaveBeenCalledWith(expect.stringContaining('Regras da Grazing salvas (versão 1).')));
 expect(f.enviados).toEqual([{caminho:'/agente/regras/configurar',corpo:{texto:PADRAO+'\n3. Nunca comenta concorrentes.',cidades:CIDADES,versao:0,idempotencia:expect.any(String)}}]);
 expect(await screen.findByText(/Versão 1 salva\./)).toBeTruthy();
 expect(f.falhar).not.toHaveBeenCalled();
});

it('não deixa salvar texto vazio nem telefone, e-mail ou CPF, e permite descartar',async()=>{
 const f=await abrir(['ia.visualizar','ia.editar'],{versao:2,texto:'1. Regra salva.',padrao:false});
 const salvar=screen.getByRole('button',{name:'Salvar regras'}) as HTMLButtonElement;
 fireEvent.change(f.campo,{target:{value:'1. Regra salva. Fale com contato@exemplo.invalid'}});
 expect(screen.getByText('Tire do texto o telefone, e-mail ou CPF antes de salvar. A Donatella repetiria esse dado a clientes.')).toBeTruthy();
 expect(salvar.disabled).toBe(true);
 fireEvent.change(f.campo,{target:{value:'  '}});
 expect(screen.getByText('As regras não podem ficar vazias.')).toBeTruthy();
 expect(salvar.disabled).toBe(true);
 fireEvent.click(screen.getByRole('button',{name:'Descartar alterações'}));
 expect(f.campo.value).toBe('1. Regra salva.');expect(f.enviados).toHaveLength(0);
});

it('edita as cidades atendidas, uma por linha, com as mesmas regras do servidor',async()=>{
 const f=await abrir(['ia.visualizar','ia.editar']);
 expect(f.cidades.value).toBe('São Paulo\nOsasco');
 const salvar=screen.getByRole('button',{name:'Salvar regras'}) as HTMLButtonElement;
 fireEvent.change(f.cidades,{target:{value:'São Paulo\nsao paulo'}});
 expect(screen.getByText('Há cidade repetida na lista.')).toBeTruthy();expect(salvar.disabled).toBe(true);
 fireEvent.change(f.cidades,{target:{value:'São Paulo\n11 99999-0000'}});
 expect(screen.getByText(/não parece nome de cidade/)).toBeTruthy();expect(salvar.disabled).toBe(true);
 fireEvent.change(f.cidades,{target:{value:'  '}});
 expect(screen.getByText('Informe ao menos uma cidade.')).toBeTruthy();expect(salvar.disabled).toBe(true);
 fireEvent.change(f.cidades,{target:{value:'São Paulo\n  Osasco  \nCotia'}});
 expect(salvar.disabled).toBe(false);fireEvent.click(salvar);
 await waitFor(()=>expect(f.enviados).toHaveLength(1));
 expect(f.enviados[0].corpo).toMatchObject({texto:PADRAO,cidades:['São Paulo','Osasco','Cotia']});
 expect(f.falhar).not.toHaveBeenCalled();
});

it('sem permissão de editar, mostra as regras sem deixar mudar',async()=>{
 const f=await abrir(['ia.visualizar'],{versao:4,texto:'1. Regra salva.',padrao:false});
 expect(f.campo.disabled).toBe(true);expect(f.campo.value).toBe('1. Regra salva.');
 expect(screen.getByText('Editar exige a permissão de editar a IA no HUB.')).toBeTruthy();
});

it('conta as regras numeradas para o resumo do cartão',()=>{
 expect(contarRegras(PADRAO)).toBe(2);
 expect(contarRegras('Sem números aqui.')).toBe(0);
 expect(contarRegras('1) Primeira\n  2. Segunda\n10. Décima')).toBe(3);
});
