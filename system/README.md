# Shadowdark-ptbr-system

Sistema **Shadowdark RPG** para **Foundry VTT (v13+)** com interface e compêndios traduzidos **nativamente em Português do Brasil (PT-BR)** — sem necessidade de Babele ou módulo externo de tradução.

## Estrutura do Projeto

- `system/` — pasta autocontida do sistema que é espelhada em `FoundryVTT/Data/systems/shadowdark-ptbr-system/`.
- `pack-sources/` — snapshots JSON legíveis dos 21 compêndios traduzidos.
- `scripts/build-packs.mjs` — extrai os compêndios da fonte (sem tocar nos arquivos `LOCK`), aplica as traduções PT-BR de `shadowdark-rpg-br`, remove referências a artes proprietárias e compila os LevelDBs em `system/packs/`.
- `scripts/deploy.mjs` — espelha `system/` para `C:\Users\heito\Documents\FoundryVTT\Data\systems\shadowdark-ptbr-system`.
- `scripts/verify.mjs` — valida JSONs, sintaxe JS, ausência de arquivos/referências restritas, caminhos internos e paridade dos 21 compêndios.

## Comandos

```powershell
node .\scripts\build-packs.mjs
node .\scripts\deploy.mjs
node .\scripts\verify.mjs
```

Ou via npm:

```powershell
npm run build
```

> **Importante:** antes de rodar `deploy.mjs`, feche qualquer mundo aberto no Foundry VTT (ou volte à tela de Setup) para que os arquivos `LOCK` não estejam em uso.

## Créditos e Licenças

- **Código-base do sistema:** derivado de [foundryvtt-shadowdark](https://github.com/Muttley/foundryvtt-shadowdark) (MIT License — Copyright © 2023 Paul Maskelyne).
- **Tradução PT-BR:** derivada de [shadowdark-rpg-br](https://github.com/luizrcb/shadowdark-rpg-br) (MIT License — Copyright © 2026 Luiz Bertoni; colaboradores: Igor Téuri / Dados Críticos, Lótus Brum, Eric Fernandes, Daniel Rocha, Daniel Mello; com apoio da LaserHead Press).
- **Tipografia:** apenas a fonte **Montserrat** (SIL Open Font License 1.1 — ver `fonts/OFL.txt`). As fontes `JSL Blackletter` e `Old Newspaper Font` foram removidas.
- **Artes e logos proprietários:** todas as imagens da *The Arcane Library* (`assets/artwork/`, `assets/logo/`, `assets/quickstart/`, `assets/scenes/`, `assets/tokens/`) foram removidas e substituídas por ícones nativos do Foundry (`icons/svg/mystery-man.svg`) ou CSS limpo.

Veja `LICENSE.txt` para os textos integrais das licenças.

## Aviso Importante para Publicação Pública

Shadowdark-ptbr-system is an independent product published under the Shadowdark RPG Third-Party License and is not affiliated with The Arcane Library, LLC or LaserHead Press. Shadowdark RPG © 2023 The Arcane Library, LLC.

> **Atenção antes de publicar/redistribuir publicamente:**
> Embora todas as artes/logos proprietários da *The Arcane Library* e as fontes com restrição de licença já tenham sido removidos deste projeto, o **conteúdo textual traduzido dos compêndios (`packs/` e `pack-sources/`)** inclui material oficial de *Shadowdark RPG* traduzido pela comunidade com autorização específica concedida ao projeto `shadowdark-rpg-br` pela **LaserHead Press** (detentora dos direitos de tradução em português) e por **Kelsey Dionne**.
> Antes de publicar ou distribuir este repositório com `packs/` preenchidos, confirme a autorização de redistribuição com a LaserHead Press / The Arcane Library — ou publique apenas o código-base do sistema sem os compêndios oficiais.
