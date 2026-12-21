# -*- coding: utf-8 -*-
"""v9.0: criar bolão já com o administrador, e busca que ignora acento."""
import os, sys, tempfile, unittest
from datetime import date
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import bolao_pro_v3 as m

BOLAO = {"nome": "Teste", "loteria": "Mega-Sena", "data_inicio": "01/12/2026", "num_participantes": 10,
         "valor_total": 60.0, "valor_parcela": 15.0, "descricao": ""}


class TestSemAcento(unittest.TestCase):
    def test_busca(self):
        self.assertIn(m._sem_acento("jessica"), m._sem_acento("JÉSSICA Conceição"))
        self.assertIn(m._sem_acento("Jéssica"), m._sem_acento("Jessica Souza"))
        self.assertEqual(m._sem_acento(None), "")


class TestCriar(unittest.TestCase):
    def setUp(self):
        self._antes = m.DB_FILE
        m.DB_FILE = os.path.join(tempfile.mkdtemp(), "t.db")
        self.db = m.Database()

    def tearDown(self):
        self.db.close()
        m.DB_FILE = self._antes

    def _parts(self, bid):
        return self.db.fetchall("SELECT * FROM participantes WHERE bolao_id=?", (bid,))

    def test_nao_participa(self):
        bid = m._criar_bolao(self.db.conn, BOLAO)
        self.assertEqual(len(self._parts(bid)), 0)
        self.assertEqual(m._cotas_ocupadas(self.db, bid), (0, 10))

    def test_isento_conta_uma_cota_sem_cadastro(self):
        bid = m._criar_bolao(self.db.conn, BOLAO, {"nome": "Adm", "paga": 0})
        self.assertEqual(len(self._parts(bid)), 0)
        self.assertEqual(m._cotas_ocupadas(self.db, bid), (1, 10))

    def test_pagando_com_pagamento(self):
        self.db.execute("INSERT INTO pessoas (nome,telefone,chave_pix) VALUES ('Adm Silva','61999990000','pix')")
        a = m._criar_bolao(self.db.conn, BOLAO)
        b = m._criar_bolao(self.db.conn, BOLAO, {"nome": "Adm", "paga": 1, "telefone": "61999990000",
                                                 "cotas": 2, "valor_pago": 30.0}, date(2026, 12, 21))
        p, = self._parts(b)
        self.assertEqual((p["nome"], p["valor_esperado"], p["is_adm"], p["chave_pix"]), ("Adm Silva", 120.0, 1, "pix"))
        g, = self.db.fetchall("SELECT * FROM pagamentos")
        self.assertEqual((g["participante_id"], g["bolao_id"], g["valor"], g["mes_referencia"], g["data_pagamento"],
                          g["depositado"]), (p["id"], b, 30.0, "12/2026", "21/12/2026", 0))
        self.assertEqual(m._cotas_ocupadas(self.db, b), (2, 10))
        self.assertEqual(self.db.fetchone("SELECT COUNT(*) n FROM pessoas")["n"], 1)
        self.assertEqual([r["id"] for r in self.db.fetchall("SELECT id FROM boloes WHERE status='ATIVO'")], [b])
        self.assertNotEqual(a, b)
        self.assertEqual(m._sugestao_adm(self.db), {"nome": "Adm", "telefone": "61999990000", "paga": 1})

    def test_sem_pagamento(self):
        b = m._criar_bolao(self.db.conn, BOLAO, {"nome": "Novo", "paga": 1, "telefone": "61988887777",
                                                 "cotas": 1, "valor_pago": 0})
        self.assertEqual(len(self._parts(b)), 1)
        self.assertEqual(self.db.fetchall("SELECT * FROM pagamentos"), [])

    def test_erro_nao_grava_nada(self):
        a = m._criar_bolao(self.db.conn, BOLAO)
        with self.assertRaises(KeyError):
            m._criar_bolao(self.db.conn, BOLAO, {"nome": "X", "paga": 1})
        self.assertEqual([(r["id"], r["status"]) for r in self.db.fetchall("SELECT id,status FROM boloes")], [(a, "ATIVO")])


if __name__ == "__main__":
    unittest.main()
