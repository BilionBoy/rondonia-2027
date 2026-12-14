# Fontes de dados

Todas as fontes usadas pelo painel "Rondônia em números" (as 9 etapas) e pela aba "O que não aparece". São públicas, sem login.

Última coleta da aba "O que não aparece": **08/10/2026, entre 16:46 e 17:02**. As 9 etapas usam a coleta de **07/10/2026**.

## Como refazer

```bash
python3 coleta_s3.py tudo          # baixa tudo de novo (uns 15 minutos; o detalhe das notas é a parte lenta)
python3 nao-aparece/build_s3.py    # gera dados-fonte/s3_resumo.json, esbocos/ e site/
python3 build.py                   # só se mudar as 9 etapas
python3 -m http.server 8765        # e abrir http://127.0.0.1:8765/esbocos/painel.html
```

Só precisa de Python 3, sem bibliotecas extras. Para coletar uma parte só: `python3 coleta_s3.py empenhos|detalhes|diarias|orgaos|rreo|msc|msc_mensal`.

## Educação · SDE

O painel usa a planilha `Educacao_RO_Final.xlsx` fornecida para o projeto, com consulta de 14/12/2026. O cadastro Escolar reúne 401 unidades, das quais 398 ativas no Censo e 153.683 estudantes nessas unidades. O cadastro não identifica ano letivo. As abas Turmas e Vagas contam vínculos de 2025 e 2026. Pressão nos indicadores executivos é o saldo negativo de uma turma principal na capacidade cadastrada, não uma medição de capacidade física. O abandono é um total estadual de 2026 sem outra matrícula ativa.

Os municípios usam a malha IBGE em `dados-fonte/ibge/`; os distritos do cadastro foram associados conforme as referências municipais da aba Auditoria. No mapa 3D, a altura mostra a intensidade do indicador em escala de raiz quadrada, calculada no recorte visível. O mapa não representa relevo físico nem marca coordenadas de escolas. A pressão em porcentagem é a parcela de turmas principais com saldo negativo sobre o total de turmas principais de cada município. Na matriz série × turno, a ocupação é o total preenchido dividido pela oferta das turmas principais da célula, e o turno é inferido pelo cadastro.

As funções, ambientes e disciplinas de lotação da planilha são consolidados estaduais; lotação por unidade está ligada por INEP. O cenário de 2027 usa vínculos principais de 2026 agrupados por escola, série, modalidade e turno, aplica o crescimento informado e permite remanejamento de vagas compatíveis dentro de cada município. As estimativas de custo usam valores fornecidos no próprio cenário.

## 1. Tesouro Nacional · Siconfi (contabilidade oficial enviada pelo Estado)

API pública: `https://apidatalake.tesouro.gov.br/ords/siconfi/tt` · documentação: https://apidatalake.tesouro.gov.br/docs/siconfi/ · Rondônia é `id_ente=11`.

| Arquivo | O que é | Consulta | Registros |
|---|---|---|---|
| `dados-fonte/s3_rreo_anexo7.json` | Restos a pagar por Poder, 2019 a 2025 | `rreo?an_exercicio={ano}&nr_periodo=6&co_tipo_demonstrativo=RREO&no_anexo=RREO-Anexo%2007&id_ente=11` | 7 anos |
| `dados-fonte/s3_msc_classe6.json` | Execução da despesa por fonte e natureza (saldo final de dez/2025, jun/2026 e ago/2026) | `msc_orcamentaria?id_ente=11&an_referencia={ano}&me_referencia={mes}&co_tipo_matriz=MSCC&classe_conta=6&id_tv=ending_balance` (paginado por `offset`) | 3 meses, cerca de 12 mil linhas cada |
| `dados-fonte/s3_msc_diarias_2026.json` | Só as diárias (naturezas 3.3.90.14 civis e 3.3.90.15 militares), jan a ago/2026 | mesma consulta, mês a mês | 8 meses |
| `dados-fonte/rgf_executivo_2026_q2_siconfi.json` | RGF do Executivo, 2º quadrimestre de 2026 (usado nas 9 etapas) | `rgf` | 1 |

Exemplo para conferir: [RREO Anexo 7 de 2025](https://apidatalake.tesouro.gov.br/ords/siconfi/tt/rreo?an_exercicio=2025&nr_periodo=6&co_tipo_demonstrativo=RREO&no_anexo=RREO-Anexo%2007&id_ente=11).

Como se lê:
- Restos a pagar **não processados** = empenhado e não entregue. O total cancelado (R$ 1,21 bi) é a soma de `RestosAPagarNaoProcessadosCancelados` do Poder Executivo, sem intraorçamentários.
- Na MSC, o empenhado é a soma das contas `622130100` a `622130400`, e o pago é a conta `622130400`. Poder Executivo = `poder_orgao` começando por `101`.
- A antiga "Fonte 100" hoje é a fonte `1500` (recursos não vinculados de impostos). Neste painel, `1500` e `1501` contam como dinheiro livre.

## 2. Portal da Transparência de Rondônia (CGE-RO)

Site: https://transparencia.ro.gov.br. Não tem API documentada. A coleta usa os mesmos endereços que o site chama, com o token do formulário (`__RequestVerificationToken`).

| Arquivo | O que é | Endereço | Registros |
|---|---|---|---|
| `dados-fonte/s3_empenhos_2025.json` | Todas as notas de empenho de 2025 (órgão, credor, empenhado, pago) | POST `/Despesa/FiltrarEmpenhos` (`AnoAvancado`, `MesInicialAvancado`, `MesFinalAvancado`, `start`, `length`) | 76.926 |
| `dados-fonte/s3_empenhos_2026.json` | Todas as notas de empenho de 2026 | idem | 58.692 |
| `dados-fonte/s3_detalhes_2025.json` | Detalhe de cada nota de R$ 200 mil ou mais: tipo, liquidado, pago, fonte, programa, ação, CNPJ, histórico | GET `/Despesa/notas-de-empenho/detalhes?id={id}` | 9.032 (90,9% do valor) |
| `dados-fonte/s3_detalhes_2026.json` | idem, 2026 | idem | 6.594 (87,4% do valor) |
| `dados-fonte/s3_diarias_2025.json` | Diárias de 2025, pessoa por pessoa | POST `/diarias/filtrar` (`Exercicio`, `MesInicial`, `MesFinal`) | 64.785 linhas, 48.929 sem repetição |
| `dados-fonte/s3_diarias_2026.json` | Diárias de 2026 | idem | 31.036 linhas, 23.658 sem repetição |
| `dados-fonte/s3_diarias_orgaos.json` | Códigos do filtro "Órgão" das diárias | página `/diarias` | 81 |

Links diretos que o portal aceita:
- Uma nota: `https://transparencia.ro.gov.br/Despesa/notas-de-empenho/detalhes?id={id}` (exemplo: [SEDUC, Instituto Veritas, R$ 35,4 mi](https://transparencia.ro.gov.br/Despesa/notas-de-empenho/detalhes?id=21673254)).
- Diárias filtradas: `https://transparencia.ro.gov.br/diarias?Exercicio=2026&MesInicial=7&MesFinal=7&Orgao=SEDUC`.

Cuidados com o portal:
- **Diárias:** a lista devolve linhas repetidas. Elas são removidas pela chave solicitação + nome + período + valor + autorização.
- **Pago de 2025:** quase não aparece (88% das notas com pago zero). Por isso, em 2025 usamos o **liquidado** (entrega) do detalhe da nota, não o pago da lista.
- **Notas sem detalhe:** algumas notas não abrem (`id=0`), como as 3 em que o governador é credor.
- **Órgãos fora do filtro:** Governadoria, Casa Civil, Cerimonial, Gabinete do Vice, CONEPOD e IESPRO aparecem nas diárias, mas não no filtro de órgão.
- **Busca combinada:** o filtro por nome de credor ignora o filtro por elemento de despesa quando os dois são usados juntos.

Consulta manual feita em 08/10/2026 e registrada no `nao-aparece/build_s3.py` (constante `GOVERNADOR`): nome do governador no filtro de diárias de 2023 a 2026 (zero registros) e como credor de empenho (3 notas, R$ 36.159,36).

## 2b. Convênios da SEAS (terceira aba)

| Arquivo | O que é | Endereço | Registros |
|---|---|---|---|
| `dados-fonte/s4_convenios_seas.json` e `.csv` | Convênios, termos de fomento e termos de cooperação/colaboração da SEAS, de 2015 a 2026 (só há registros de 2019 em diante) | POST `/convenios/ConsultaConvenios` (`CodigoUnidadeGestora`, `TipoDocumento` = 2 convênio, 11 fomento, 13 cooperação; `Ano` obrigatório) | 496 (484 instrumentos e 12 rescisões) |

Coleta: `python3 coleta_convenios.py SEAS` (serve para qualquer órgão: troque a sigla). Build: `python3 convenios/build_convenios.py`. O portal não dá link por convênio, só a página geral (https://transparencia.ro.gov.br/convenios); o número do processo SEI vem em cada linha.

## 2c. Tecnologia no Estado (quarta aba), coleta de 12/10/2026

| Arquivo | O que é | Endereço | Registros |
|---|---|---|---|
| `dados-fonte/s5_contratos.json` e `.csv` | **Todos os contratos** de todos os órgãos, 2015–2026 (ano = ano de cadastro no portal) | POST `/contratos/consultacontratos` (`TipoDocumento=1`, `Ano`; sem filtro de órgão) | 9.611 |
| `tecnologia/revisao/R_*.json` | Revisão contrato a contrato do que é tecnologia (categoria, função, produto, nota), feita por 10 revisores sobre 2.062 contratos de 2023–2026 ou vigentes; regra em `tecnologia/revisao/_BRIEFING.md` | — | 751 de tecnologia |
| `dados-fonte/s5_empenhos_tic.json` | Notas de empenho do elemento de despesa 40 (TIC), 2023–2026, todos os Poderes, com a ficha de detalhe de cada nota | POST `/Despesa/FiltrarEmpenhos` (`CodElementoDespesa` = 33904000 e 44904000) + `/Despesa/notas-de-empenho/detalhes` | 3.445 |
| `dados-fonte/pca/2026/*.pdf` e `pca_2026_ti.json` | Planos de Contratações Anuais 2026 (portarias no DOE) e os itens de TI extraídos | GET `/Licitacoes/FiltrarAnexosPac?filtroId=` (página `/licitacoes/planoanualdecontratacoes`) | 38 PDFs |
| `dados-fonte/s5_empresas.json` | Cadastro público de cada CNPJ (atividade, abertura, porte, município, situação). Sem nomes de sócios | BrasilAPI `/api/cnpj/v1/{cnpj}` (dados da Receita Federal) | — |
| `dados-fonte/s5_tecnologia.json` | Base consolidada da aba (gerada pelo build) | — | — |

Ordem: `python3 coleta_contratos.py` → `python3 tecnologia/classificar.py` (triagem por regra) → revisão (`tecnologia/revisao/`) → `python3 tecnologia/coleta_empenhos.py` → `python3 tecnologia/build_tecnologia.py` → `python3 tecnologia/coleta_empresas.py` → build de novo.

**Regras de leitura da aba**
- **Foco:** contratos cadastrados de 2023 a 2026, mais os anteriores ainda vigentes em 12/10/2026. Os de 2015 a 2022 ficam guardados em `s5_contratos.json`, fora das contas.
- **Valor:** é o "valor global" do portal, o total previsto para toda a vigência, sem aditivos, somado pelo ano de cadastro. Não é gasto anual.
- **Frota e abastecimento** (sistema e cartão) ficam em bloco separado, porque o valor inclui o combustível e as peças.
- **Fora das somas:**
  - 10 rescisões;
  - 1 contrato com valor implausível: o ERP da SOPH, de R$ 135,2 mi, marcado em `VALOR_A_CONFERIR`.
- **Órgão vazio no portal:** é deduzido pelo prefixo do processo SEI (ex.: 0040 = SOPH).
- **Empenho:**
  - o fundo aparece pelo órgão gestor (FES = SESAU, FUNESP = SESDEC, FUNDAT = SEFIN);
  - TJ, ALE, TCE, MP e DPE (e seus fundos) ficam fora das somas do Executivo.
- **Equipamento de informática** (4.4.90.52) não tem elemento próprio. Por isso só aparece pelos contratos.
- **"Repetidos":** a mesma função contratada separadamente por 2 ou mais órgãos. A compra de bens (computadores, periféricos etc.) não entra.

## 2d. Quem vende ao Estado (quinta aba) e ampliações da quarta aba, 12/10/2026

| Arquivo | O que é | Registros |
|---|---|---|
| `dados-fonte/s3_empenhos_2021..2026.json` | Todas as notas de empenho (lista) | 59 a 65 mil por ano |
| `dados-fonte/s5_elemento_por_nota.json` | Elemento de cada nota (lista filtrada por `CodElementoDespesa`) | — |
| `dados-fonte/s5_varredura.json` | Detalhe das notas dos elementos 39, 30, 52, 37, 35… a partir de R$ 5 mil, credores não claramente de outra área | 31.595 |
| `dados-fonte/s5_detalhes_tudo.json` | Detalhe de todas as notas a empresas a partir de R$ 20 mil | 37.708 |
| `dados-fonte/s5_convenios.json` | Todos os convênios, termos de fomento e de cooperação (sem filtro de órgão) | 9.115 |
| `dados-fonte/s5_acordos_sem_repasse.json` | Acordos sem repasse financeiro (`/convenios/filtrartransferenciassemrepasses`) | 391 |
| `dados-fonte/s5_parceria_ufmg_brtec.json` | Empenhos à Fundação Christiano Ottoni e à BR TEC, 2021–2026 | 27 |
| `dados-fonte/pncp/` e `s5_pncp_estado.json` | Contratações do Estado no PNCP, todas as modalidades, 2023–2026 (9.128) | 13/10/2026 |
| `s5_pncp_ti.json` (`tecnologia/cruza_pncp.py`) | Processos de compra de TI do Executivo no PNCP (405), cruzados com os contratos pelo processo SEI; aba Tecnologia, visão "Processos de compra" | 13/10/2026 |

**Regras:**
- **Credor** classificado em empresa, órgão público, folha/consignação, dívida ou pessoa física. Pessoa física = CPF mascarado no detalhe.
- **Tecnologia** é nota por nota:
  - elemento 40;
  - ou histórico de TI;
  - ou CNAE de TI sem histórico de outra coisa;
  - ou parceria (FCO/BR TEC);
  - nas notas avulsas da varredura geral, régua mais rígida;
  - suprimentos de fundos de servidores de TI (COTIC, CTI, GTI…) entram agrupados.
- **Frota** é nota por nota: gestora de cartão ou locadora pelo credor; abastecimento, combustível, locação, manutenção de veículo, pneus ou aquisição de veículo pelo histórico. Saem transporte escolar, fretamento, passagens e obras de abastecimento de água.
- **Modalidade:** a do detalhe da nota.
- **Sem detalhe:** notas abaixo de R$ 20 mil (fora dos elementos de TI) aparecem como "nota não aberta".

## 2f. Custo da máquina (sexta aba), 14 e 15/11/2026

| Arquivo | O que é | Origem |
|---|---|---|
| `dados-fonte/s8_folha_2026_10.json` | Folha de outubro/2026 do Executivo agregada por vínculo, órgão, CDS e faixa (sem matrícula) | SEGEP, Relação de Servidores Ativos e Afastados 10/2026 (versão "Atualizado", com unidade e departamento) e Servidores Aguardando Aposentadoria 10/2026, em `../quadro-servidores/` |
| `dados-fonte/s8_pagamentos_2026.json`, `s8_pagamentos_2025.json` | Todas as ordens bancárias, com subelemento, UG, credor, nota, OB, data e valor | POST `/fornecedor/getempenhofornecedores` (`DataInicial`, `DataFinal`, `start`, `length` até 2000), mês a mês, conferido com `recordsTotal` |
| `dados-fonte/s8_regionais_2026.json` | Custo das 10 SER e da COOREG em 2026 e projeção 2027-2030 | Planilha de execução v04 de 13/11/2026 (SIGEF, UG 110009, posição 12/11) |
| `dados-fonte/s8_estradas.json` | Malha estadual (traçado simplificado), pontes com coordenadas, trechos, valor reavaliado e somas por município e residência | Geoportal do DER-RO, página pública `https://geo.der.ro.gov.br` (dados embutidos no atributo `data-page`), 15/11/2026; `maquina/coleta_estradas.py` |
| `dados-fonte/s8_diarias_der.json` | Diárias e passagens do DER por mês, 2022 a 2026 (até 10/11), servidores por faixa do total do ano, concentração; sem nome nem CPF | Planilha da equipe de transição `Diarias_Passagens_DER_Mensal_2022_2026_v03_2026-11-14.xlsx`, sobre os relatórios de pagamentos do DER (unidade 110025; diárias e natureza 3.3.90.33); soma conferida: R$ 118.981.956,55 e 1.675 servidores |
| `dados-fonte/s8_custeio.json` | Conferência: notas de 2023-2026 classificadas pelo histórico (combustível, manutenção, locação, aluguel) | Lista e ficha das notas (`s3_empenhos_*`, `s5_detalhes_por_chave_*`) |

Cuidados:
- **Subelemento só no pagamento.** O filtro de empenhos do portal aceita o elemento (6 dígitos) e ignora o subelemento: `33903001` devolve o mesmo que `33903000`. A ficha da nota traz "Item de despesa: Indefinido". O subelemento está nos pagamentos de fornecedores (`especificacaoDespesa`).
- **Elemento de 2026 em `s5_elemento_por_nota.json` não serve:** foi coletado com `?id=` anteriores à recarga de 15/10, e ids reaproveitados levam a outras notas.
- **Em 14/11/2026 a lista de empenhos de 2026 estava em recarga** (só jan-abr, 22.689 notas contra 62.988 em 30/10). Os pagamentos de fornecedores estavam completos.
- **Pago de 2026 pelas notas de 2026 subestima o aluguel:** parte é paga com notas de 2025 (restos a pagar). Por isso vale a ordem bancária do ano, qualquer que seja o ano da nota.
- **Transporte escolar entra em veículos** (3.3.90.39.93, R$ 42,6 mi pagos em 2026 até 12/11): é serviço de transporte de alunos contratado e pago pelo Estado (SEDUC). Ficam fora só aeronaves (táxi aéreo, helicóptero, peças e combustível de aviação) e os outros Poderes.
- **Organograma das regionais:** custo por habitante = custo estimado de 2026 da regional ÷ população dos seus municípios (IBGE, Censo 2022, `dados-fonte/ibge/ro-populacao-censo2022.json`); os 52 municípios casam pelo nome.
- **Ambulâncias entram em veículos** (3.3.90.39.61, socorro e salvamento, só no Fundo Estadual de Saúde): transporte de pacientes entre hospitais por ambulância contratada (tipos B e D), R$ 24,7 mi pagos em 2026 até 12/11. A UTI aérea (táxi aéreo) fica fora com as aeronaves; guincho de viatura no mesmo código conta como manutenção.
- **Fundo com a secretaria:** o Fundo Estadual de Saúde aparece como SESAU, o FITHA como DER e o FEPRAM como SEDAM.
- **Estatais fora:** CAERD e SOPH passaram a pagar pelo SIGEF em 2026 (UG 110050 e 110051; R$ 22,7 mi nos tipos do painel, quase tudo energia da CAERD). Ficam fora para comparar com 2025.
- **Contas e apoio** (subelementos conferidos pelos credores e históricos): energia 3.3.90.39.43; água e esgoto 3.3.90.39.44 e 3.3.91.39.44; telefone e internet 3.3.90.40.05, 3.3.90.40.06 e 3.3.90.39.58; correios 3.3.90.39.74 e 3.3.90.39.47; vigilância 3.3.90.39.77 e 3.3.90.37.05; limpeza 3.3.90.39.78 e 3.3.90.37.03; manutenção de prédios 3.3.90.39.16; mão de obra de apoio 3.3.90.37.01; diárias 3.3.90.14.14 e 3.3.90.15.14; passagens 3.3.90.33.01 (na SESAU inclui passagem de paciente em tratamento fora do domicílio). Ficam fora remédio, serviço hospitalar, alimentação de presos e pacientes e repasse a município: são a política pública, não a máquina.
- **Custo por secretaria:** folha bruta de outubro × 13⅓ (12 salários, 13º e 1/3 de férias), sem encargos, mais o custeio pago, cada tipo estendido a dezembro na mesma proporção do total do tipo. Hospitais e laboratórios (HB, João Paulo II, Cemetron, Policlínica, Lacen, HRE, Cepem, Cero, Lepac) somam na SESAU; os 3.641 servidores sem unidade na planilha ficam fora.
- **Aguardando aposentadoria** (SEGEP, referência 10/2026): 898 servidores afastados para aguardar a aposentadoria, R$ 7,39 mi brutos por mês (× 13 = R$ 96,1 mi por ano, sem encargos). Órgão, cargo e vínculo vêm da folha de outubro, casada pelo MD5 da matrícula (898 de 898). Tempo de espera contado do início do afastamento até 31/10/2026. "Já custou" é estimativa: salário de outubro × meses desde o afastamento × 13/12. Quem concede a aposentadoria é o IPERON.
- **Diárias do DER, além do total:** cada ano tem um processo SEI que concentra as diárias (2025: 0009.001444/2025-49, R$ 34,4 mi, 32 notas); os 20 que mais receberam aparecem sem nome (posição, valor, meses com diária, pagamentos); as passagens trazem agência, CNPJ, histórico, processo e nota de cada pagamento.
- **Diárias fora de Pagamentos de fornecedores:** o DER pagou R$ 34,5 mi em diárias em 2025 (relatório do DER) e, em Pagamentos de fornecedores do Portal, o subelemento de diárias do DER e do FITHA tem R$ 0 em 2025 e em 2026. Por isso o valor de diárias da etapa Contas é piso; o do DER está na etapa Diárias DER. A consulta de Diárias do Portal (`/Diarias`) mostra por servidor.
- **Estradas** (`dados-fonte/s8_estradas.json`, Geoportal do DER de 15/11/2026): quilômetros pela soma do cadastro de trechos (6.967 km: 1.629 asfalto, 3.691 terra, 176 planejada, 1.471 de interesse de incorporar, que ainda não é do Estado), a mesma conta do relatório "Rodovias DER"; o traçado é só desenho (simplificado em ~33 m). Trecho em mais de um município divide a extensão em partes iguais. Pontes de madeira = ponte de madeira, pontilhão de madeira e pontilhão de madeira e aço (108, 2.467 m). Repasses do DER (DER e FITHA) a prefeituras: município pelo nome do credor, pelo histórico da nota ou pelo histórico das notas do mesmo CNPJ (fundo municipal); R$ 3,1 mi ficaram sem município.
- **Empenhado de cartão de combustível e manutenção** fica abaixo do real (as notas estimativas não somam o reforço; ver seção 5). Por isso o pago.

## 3. Dados das 9 etapas (coleta de 07/10/2026)

| Arquivo | Fonte |
|---|---|
| `dados-fonte/s1_dados.json` | Portal da Transparência RO e COGES: LOA 2026 por órgão, mês, função e grupo; emendas por fonte e tipo |
| `dados-fonte/s1_lazy_doe-atos.json` | Diário Oficial do Estado: 454 atos de crédito adicional de 2026 |
| `dados-fonte/s1_lazy_emendas-liberacoes.json` | Liberações de emendas por deputado e município (OFIP + planilha; **não oficial**, sem 2022) |
| `dados-fonte/s1_lazy_renuncia.json` | SEFIN / SIDIEC: renúncia de receita 2017–2026 |
| `dados-fonte/s2_cargos.json` | LC 965/2017 e decretos de estrutura: 1.950 cargos comissionados, órgãos e unidades gestoras |
| `dados-fonte/s2_estatais.json` | 15 estatais e conselhos |
| `dados-fonte/ibge/` | IBGE: malha e nomes dos 52 municípios |

A aba "O que não aparece" também usa o `s1_dados.json` (empenhado por órgão e emendas) e o `s2_cargos.json` (nome por extenso das siglas).

## 4. O que é gerado

`dados-fonte/s3_resumo.json` reúne os números e as tabelas que a aba mostra:

| Tabela | Linhas |
|---|---|
| Notas sem entrega de 2025 | 2.506 |
| Notas sem entrega de 2026 | 1.719 |
| Restos a pagar do Tesouro | 84 |
| Empenhos parados de 2026 | 230 |
| Diárias na contabilidade | 1.824 |
| Diárias no portal por órgão e mês | 828 |
| Empenhado por órgão × notas | 81 |
| Viagens (agências, aéreas, táxi aéreo, hotéis) | 1.446 |

Esse arquivo vai junto com a página. Os brutos `s3_empenhos_*`, `s3_detalhes_*`, `s3_diarias_*` e `s3_msc_classe6.json` ficam fora do git (`.gitignore`), porque são grandes e trazem nome de servidor nas diárias. Para refazê-los, use o `coleta_s3.py`.

## 5. Regras de leitura

- **"Sem entrega"** = valor empenhado menos o liquidado (no ano e depois), nota por nota. Não prova irregularidade: pode ser contrato ainda em execução.
- **R$ 718 mi** dos R$ 2,42 bi sem entrega de 2025 têm como credor um ente público (fundos, secretarias, municípios). Só de fornecedores privados são **R$ 1,70 bi**.
- **"Sem nota visível"** = empenhado por órgão (despesa do portal) menos a soma das notas listadas no mesmo portal. Parte pode ser folha publicada de outra forma.
- **Diárias:** a contabilidade conta pelo mês do pagamento; o portal, pelo mês de início da viagem.
- **"Orçamento secreto"** é o termo das emendas de relator do Congresso (2020–2022). Aqui o certo é **"orçamento opaco"**.
- Empenho global e estimativo são legais (Lei 4.320/64, art. 60).
