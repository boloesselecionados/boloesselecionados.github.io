"""v8.8: saque emergencial já reposto não desconta do saldo do bolão."""
import re, sqlite3, unittest
from pathlib import Path
import bolao_pro_v3 as app


class TestSaqueReposto(unittest.TestCase):
    def setUp(self):
        self.c = sqlite3.connect(":memory:")
        self.c.row_factory = sqlite3.Row
        self.c.execute("CREATE TABLE saques_emergenciais (id INTEGER PRIMARY KEY,"
                       " bolao_id INTEGER, valor REAL, reposto INTEGER DEFAULT 0)")

    def saque(self, bolao, valor, reposto):
        self.c.execute("INSERT INTO saques_emergenciais (bolao_id,valor,reposto) VALUES (?,?,?)",
                       (bolao, valor, reposto))

    def em_aberto(self, bolao):
        return app._saques_em_aberto(lambda q, p: self.c.execute(q, p).fetchone(), bolao)

    def test_sem_saque(self):
        self.assertEqual(self.em_aberto(1), 0)

    def test_devolvido_nao_conta(self):
        self.saque(1, 2325.0, 1)
        self.assertEqual(self.em_aberto(1), 0)

    def test_conta_so_o_que_falta_repor_do_proprio_bolao(self):
        self.saque(1, 2325.0, 1); self.saque(1, 100.0, 0)
        self.saque(1, 50.0, None); self.saque(2, 900.0, 0)
        self.assertEqual(self.em_aberto(1), 150.0)

    def test_nenhuma_tela_soma_todos_os_saques(self):
        codigo = Path(app.__file__).read_text(encoding="utf-8")
        self.assertEqual(len(re.findall(r"SUM\(valor\)[^\"]*FROM saques_emergenciais", codigo)), 1)


if __name__ == "__main__":
    unittest.main()
