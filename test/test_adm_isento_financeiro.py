"""v8.9: Financeiro conta o administrador que não paga, sem cobrar dele."""
import unittest
import bolao_pro_v3 as app


class TestAdmIsentoFinanceiro(unittest.TestCase):
    def test_regra(self):
        self.assertIsNotNone(app._linha_adm_isento({"adm_nome": "Elton", "adm_paga": 0}, False))
        self.assertIsNone(app._linha_adm_isento({"adm_nome": "Elton", "adm_paga": 0}, True))
        self.assertIsNone(app._linha_adm_isento({"adm_nome": "Elton", "adm_paga": 1}, False))
        self.assertIsNone(app._linha_adm_isento({"adm_nome": None, "adm_paga": 0}, False))

    def test_total(self):
        pagantes = [{"id": i} for i in range(55)]
        adm = app._linha_adm_isento({"adm_nome": "Elton", "adm_paga": 0}, False)
        self.assertEqual(app._texto_total_participantes([adm] + pagantes), "56 (55 pagam)")
        self.assertEqual(app._texto_total_participantes(pagantes), "55")
        self.assertEqual((adm["pago"], adm["saldo"], adm["ve"]), (0, 0, 0))


if __name__ == "__main__":
    unittest.main()
