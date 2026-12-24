# Shadowdark-ptbr-system

Sistema **Shadowdark RPG** para **Foundry VTT (v13+, verificado em v14)** com interface e compêndios traduzidos **nativamente em Português do Brasil (PT-BR)** — sem necessidade de Babele ou módulo externo de tradução.

## Destaques

- **PT-BR nativo:** interface completa traduzida (incluindo *Jogo Pausado*, menus, fichas e avisos) e 21 compêndios prontos para uso.
- **Compêndios revisados e desduplicados:** conteúdo consolidado sem entradas duplicadas, com abas de Talentos enriquecidas (*Detalhes*, *Efeitos*, *Descrição* e *Fonte*).
- **Identidade visual própria (UI):** plano de fundo da tela de Setup (`setup-background.webp`), emblema do sistema (`system-emblem.webp`), tokens padrão (`default-player-token.webp` e `default-npc-token.webp`) e capa própria para a aventura *A Cidadela Perdida do Minotauro Escarlate*.
- **Bestiário completo ilustrado (`244/244` monstros — `488` arquivos `.webp`):**
  - Retrato `512×512` e token circular `512×512` com anel vermelho em estilo **OSR xilogravura 1-bit sobre fundo `#000000` liso**.
  - **41** gravuras em domínio público adaptadas para xilogravura 1-bit.
  - **203** artes OSR originais em corpo inteiro (**174** via `Qwen-Image-2512` local, licença Apache 2.0, e **29** artes originais do projeto; todas rastreadas em `scripts/monster-art-map.json`).

## Estrutura do Projeto

- `system/` — pasta autocontida do sistema espelhada em `FoundryVTT/Data/systems/shadowdark-ptbr-system/`.
  - `system/assets/ui/` — ativos visuais de interface (fundo, emblema e tokens padrão).
  - `system/assets/monsters/` — `488` arquivos `.webp` (`244` retratos + `244` tokens circulares).
- `pack-sources/` — snapshots JSON legíveis dos 21 compêndios traduzidos.
- `scripts/compile-packs.mjs` — aplica o mapeamento de artes (`scripts/monster-art-map.json`) e compila de forma autônoma os 21 LevelDBs em `system/packs/` a partir de `pack-sources/`.
- `scripts/build-packs.mjs` — pipeline completo para extrair da fonte (sem tocar nos arquivos `LOCK`), aplicar traduções PT-BR, remover referências restritas e recompilar os compêndios.
- `scripts/make-token.py` — gera tokens circulares `512×512` com borda colorida a partir das ilustrações processadas.
- `scripts/monster-art-map.json` — manifesto com origem, lote e licença de cada um dos `244` monstros ilustrados.
- `scripts/deploy.mjs` — espelha `system/` para `FoundryVTT/Data/systems/shadowdark-ptbr-system`.
- `scripts/verify.mjs` — valida JSONs, sintaxe/imports JS, ausência de arquivos ou referências restritas, UUIDs internos, paridade dos 21 compêndios e integridade dos `244/244` pares de artes de monstros.

## Comandos

Compilação autônoma dos compêndios (a partir de `pack-sources/`):

```powershell
node .\scripts\compile-packs.mjs
node .\scripts\deploy.mjs
node .\scripts\verify.mjs
```

Extração e rebuild completo a partir dos projetos de origem:

```powershell
node .\scripts\build-packs.mjs
node .\scripts\deploy.mjs
node .\scripts\verify.mjs
```

Ou via npm:

```powershell
npm run compile:packs
npm run build
```

> **Importante:** antes de rodar `deploy.mjs`, feche qualquer mundo aberto no Foundry VTT (ou volte à tela de Setup) para que os arquivos `LOCK` não estejam em uso.

## Créditos e Licenças

- **Código-base do sistema:** derivado de [foundryvtt-shadowdark](https://github.com/Muttley/foundryvtt-shadowdark) (MIT License — Copyright © 2023 Paul Maskelyne).
- **Tradução PT-BR:** derivada de [shadowdark-rpg-br](https://github.com/luizrcb/shadowdark-rpg-br) (MIT License — Copyright © 2026 Luiz Bertoni; colaboradores: Igor Téuri / Dados Críticos, Lótus Brum, Eric Fernandes, Daniel Rocha, Daniel Mello; com apoio da LaserHead Press).
- **Tipografia:** apenas a fonte **Montserrat** (SIL Open Font License 1.1 — ver `fonts/OFL.txt`). As fontes `JSL Blackletter` e `Old Newspaper Font` foram removidas.
- **Artes e logos:** todas as imagens e logos proprietários da *The Arcane Library* (`assets/artwork/`, `assets/logo/`, `assets/quickstart/`, `assets/scenes/`, `assets/tokens/`) foram removidos. Os ativos atuais em `system/assets/ui/` e `system/assets/monsters/` são compostos exclusivamente por gravuras em domínio público e artes OSR originais do projeto (rastreabilidade completa por criatura em `scripts/monster-art-map.json`).

Veja `LICENSE.txt` para os textos integrais das licenças.

## Aviso Legal e Third-Party License

Shadowdark-ptbr-system is an independent product published under the Shadowdark RPG Third-Party License and is not affiliated with The Arcane Library, LLC or LaserHead Press. Shadowdark RPG © 2023 The Arcane Library, LLC.

> **Nota sobre o conteúdo textual dos compêndios:**
> Todas as artes/logos proprietários da *The Arcane Library* e as fontes com restrição de licença foram removidos deste projeto. O conteúdo textual traduzido dos compêndios (`pack-sources/` e `packs/` compilados) inclui material oficial de *Shadowdark RPG* traduzido pela comunidade com base no projeto `shadowdark-rpg-br`, com apoio/autorização concedida originalmente pela **LaserHead Press** (detentora dos direitos de tradução em português) e por **Kelsey Dionne**. Caso deseje redistribuir derivados, verifique os termos aplicáveis junto à LaserHead Press e à The Arcane Library.
