# Donatella: menos conversas na equipe

Partes 1, 2 e 3 do plano de autonomia (09/12/2026). O objetivo é que a Donatella resolva sozinha o que já sabe e chame a equipe só quando precisa de verdade. Nada aqui muda o banco: não há SQL nova.

## 1. Menos ruído

- **Mensagem pronta do anúncio.** "Olá *Grazing Table & Co*, podem me ajudar?" e "Tenho interesse e queria mais informações" não viram mais conversa de produto nem dúvida. Ela se apresenta e pergunta o que o cliente procura (fonte `donatella_abertura_v1`).
- **Pronta de atendente.** "Olá, Grazing Table & Co, gostaria de falar com um atendente" também é respondida por ela. Ela se apresenta, pergunta o que o cliente procura e assume a conversa, sem oferecer a equipe (`donatella_abertura_atendente_v1`). Desde 15/12/2026, no núcleo de conversa, o código também segura o modelo: se ele chamar a equipe por causa dessa frase, a chamada volta uma vez e, se ele insistir, sai a apresentação padrão. Com uma pergunta escrita junto ("... com um atendente. Vocês aceitam pedido para o dia 31/12?"), ela responde à pergunta. O pedido de atendente escrito pelo próprio cliente, sem o nome da Grazing, continua indo direto para a equipe (`HUMANO_SOLICITADO`).
- **Resposta automática de outra empresa.** Pode ser uma campanha que caiu num WhatsApp Business que responde sozinho ("Agradecemos seu contato", "Em breve retornaremos"). Nesse caso ela fica quieta, sem chamar o modelo, sem caso e sem dúvida (`SEM_RESPOSTA_NECESSARIA`). Para isso basta "mensagem automática" no texto ou dois sinais juntos. Um sinal só não basta: "Obrigada pelo contato, vou pensar" é de cliente.
- **Aba Dúvidas.** "Esperando você", e o aviso "dúvidas esperando sua resposta", mostram só a dúvida cuja conversa a Donatella está segurando. Quando a equipe já está na conversa, a dúvida vai para o grupo "Com a equipe", fechado. Ela continua lá para quem quiser ensinar a Donatella. Se a faixa do Chat não puder ser lida, vale a regra antiga.

## 2. Conhecimento em todo assunto

- **O conhecimento entra em todo assunto.** Isso vale também para produto, preço, estoque, frete, agenda e pedido. Antes, nesses assuntos, ficava de fora todo conhecimento com as palavras preço, valor, estoque, disponível, frete ou prazo; no produto, também entrega. Por isso a política de cancelamento ("estornamos o valor") não chegava às perguntas de pedido.
- **Valor em dinheiro.** O conhecimento que cita um valor (`R$`, `US$`, "50 reais") continua fora nos assuntos com ferramenta. O valor vem do site (`VALOR_EM_DINHEIRO`).
- **Site fora do ar.** Se a ferramenta (o site) falha, a resposta sai do conhecimento aprovado. Se nada servir, vai para a equipe como antes, com o motivo `FERRAMENTA_OU_LIMITE_INDISPONIVEL`.
- **Proteções que continuam.** A ordem da hierarquia (site, equipe, conhecimento) e as travas dos vetos seguem valendo. Um exemplo é o veto 6: não falar da situação do pedido sem consultar.
- `CONTEUDO_COMERCIAL_MUTAVEL` continua decidindo quando a resposta do consultor fica só na conversa, sem virar conhecimento geral.

## 3. Aprender com a equipe

- **De onde vem.** Para cada dúvida ainda sem resposta, o servidor procura o que a equipe respondeu ao cliente na conversa nas 24 h seguintes (`respostasEquipeTx`). Entram até 3 mensagens de texto da equipe.
- **O que fica de fora.**
  - Confirmação solta ("Sem problemas!").
  - Mensagem com link: produto e preço vêm do site.
  - Pergunta de volta ao cliente.
  - Texto com telefone, e-mail ou CPF.
- **Nada é guardado sozinho.** A proposta vai junto do caso em `GET /duvidas` (`respostaEquipe`), só para quem pode ler as mensagens.
- **Aba Dúvidas.** O grupo "A equipe já respondeu" fica no topo, com o selo "Equipe respondeu". O cartão já vem com a resposta da equipe preenchida (sem a saudação), para ajustar e tirar o que for só daquele cliente. "Guardar para os próximos" registra a resposta no caso (o cliente não recebe nada) e aprova o conhecimento. "Não precisa de resposta" descarta.
- **Visão geral.** "Precisa de você" avisa quantas respostas da equipe estão para guardar.
- **Quando a Donatella ainda segura o cliente,** nada é preenchido: ali a resposta vai para o cliente.
- **Custo.** Não usa IA.

## Fora daqui

- **Mídia sem texto** (foto, comprovante) continua indo para a equipe: pode ser um comprovante ou um problema no pedido.
- **Áudio** é a parte 5 do plano.
