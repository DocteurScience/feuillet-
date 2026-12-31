# Bienvenue dans Feuillet

Écris en Markdown : la mise en forme apparaît **pendant la frappe**. Place le curseur sur un mot en *italique* ou sur un titre pour revoir les symboles.

[TOC]

## Le texte

Du **gras**, de l'*italique*, du ~~barré~~, du ==surligné==, du `code`, H~2~O et x^2^. Un [lien vers Typora](https://typora.io) s'ouvre avec Ctrl+clic. Les emojis se tapent `:tada:` :tada:, et une note[^1] s'affiche au survol.

> Une citation, pour changer de ton.

- Une liste à puces
  - avec un second niveau
- Tab et Maj+Tab changent le niveau

1. Premier
2. Deuxième

- [x] Installer Feuillet
- [ ] Écrire quelque chose

## Un tableau modifiable

Clique dans une cellule, puis passe à la suivante avec Tab.

| Fruit  | Quantité | Prix   |
| ------ | :------: | -----: |
| Pomme  | 4        | 2,40 € |
| Cerise | 30       | 5,10 € |

## Du code et des formules

```python
def saluer(nom: str) -> str:
    return f"Bonjour {nom} !"  # un exemple
```

L'identité d'Euler s'écrit $e^{i\pi} + 1 = 0$, et une intégrale :

$$
\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}
$$

## Un diagramme

```mermaid
flowchart LR
  Idée --> Brouillon --> Relecture --> Publication
```

---

[^1]: Les notes de bas de page sont rassemblées à la fin du document exporté.
