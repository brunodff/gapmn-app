"""Testes da regra de 08/12/2026 (item de responsabilidade por danos). Rodar na pasta kit/:
   python3 testes_responsabilidade_danos.py   → deve terminar com TODOS OS TESTES PASSARAM"""
from motor import responsabilidade_danos as RD

ESPERADO = ("9.4. O contratado será responsável pelos danos causados diretamente à Administração ou a terceiros em "
            "razão da execução do contrato, e não excluirá nem reduzirá essa responsabilidade a fiscalização ou o "
            "acompanhamento pelo CONTRATANTE, que ficará autorizado a descontar dos pagamentos devidos ou da garantia, "
            "caso exigida, o valor correspondente aos danos sofridos;")
falhas = 0
def ok(c, msg):
    global falhas
    print(("  ok  " if c else "  ERRO ") + msg); falhas += (not c)

# 1) devem ser trocados
trocar = [
 ("modelo AGU (caso TIM)", "9.4. Responsabilizar-se pelos vícios e danos decorrentes da execução do objeto, bem como por "
  "todo e qualquer dano causado à Administração ou terceiros, não reduzindo essa responsabilidade a fiscalização ou o "
  "acompanhamento da execução contratual pelo CONTRATANTE, que ficará autorizado a descontar dos pagamentos devidos ou da "
  "garantia, caso exigida, o valor correspondente aos danos sofridos;"),
 ("'será responsável por todo e qualquer dano'", "9.4. O CONTRATADO será responsável por todo e qualquer dano causado à "
  "Administração ou a terceiros, não excluindo nem reduzindo essa responsabilidade a fiscalização pelo CONTRATANTE;"),
 ("'responsabilizar-se por quaisquer danos'", "9.4. Responsabilizar-se por quaisquer danos causados direta ou indiretamente "
  "à União ou a terceiros, decorrentes de sua culpa ou dolo na execução do contrato;"),
 ("'deverá responsabilizar-se'", "9.4. O contratado deverá responsabilizar-se por todos os danos causados à Contratante "
  "ou a terceiros;"),
 ("'responderá por todo e qualquer dano'", "9.4. A CONTRATADA responderá por todo e qualquer dano causado à Administração "
  "ou a terceiros na execução do contrato;"),
]
for nome, t in trocar:
    novo, mudou = RD.ajustar_item(t)
    ok(mudou and novo == ESPERADO, f"troca – {nome}")

novo, mudou = RD.ajustar_item("12.3. O CONTRATADO será responsável por todo e qualquer dano causado à Administração ou a terceiros.")
ok(mudou and novo.startswith("12.3. O contratado será responsável pelos danos causados diretamente") and novo.endswith("sofridos."),
   "mantém o número (12.3) e o ponto final do item original")
novo2, mudou2 = RD.ajustar_item(ESPERADO)
ok(not mudou2 and novo2 == ESPERADO, "texto já no padrão: não muda (rodar de novo dá o mesmo resultado)")

# 2) NÃO devem ser trocados
manter = [
 ("Administração não responde", "8.2. A Administração não responderá por quaisquer compromissos assumidos pelo CONTRATADO "
  "com terceiros, ainda que vinculados à execução do contrato, bem como por qualquer dano causado a terceiros em decorrência "
  "de ato do CONTRATADO, de seus empregados, prepostos ou subordinados."),
 ("reparar vícios", "9.3. Reparar, corrigir, remover, reconstruir ou substituir, às suas expensas, no total ou em parte, "
  "no prazo fixado pelo fiscal do contrato, os bens e serviços nos quais se verificarem vícios, defeitos ou incorreções;"),
 ("garantia", "11.4. A garantia assegurará o pagamento de prejuízos causados à Administração ou a terceiros, decorrentes de "
  "culpa ou dolo durante a execução do contrato;"),
 ("sanção", "12.5. Na aplicação das sanções serão considerados a natureza e a gravidade da infração, as peculiaridades do caso "
  "e os danos que dela provierem para a Administração Pública;"),
 ("indenização na extinção", "13.6. O termo de extinção, sempre que possível, será precedido de relação dos pagamentos já "
  "efetuados e ainda devidos e indenizações e multas;"),
]
for nome, t in manter:
    novo, mudou = RD.ajustar_item(t)
    ok(not mudou and novo == t, f"mantém – {nome}")

print("\nTODOS OS TESTES PASSARAM" if not falhas else f"\n{falhas} TESTE(S) FALHARAM"); raise SystemExit(1 if falhas else 0)
