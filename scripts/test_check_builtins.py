import copy
import unittest

import check_builtins as builtins
import check_subscriptions as subscriptions


class BuiltinTests(unittest.TestCase):
    def setUp(self):
        self.document = builtins.check(subscriptions.ROOT)

    def test_current_catalog_passes_without_becoming_subscriptions(self):
        self.assertEqual(set(self.document['sites']), {'kanju51', 'jianpian', 'netflixgc'})

    def test_private_or_credentialed_addresses_are_rejected(self):
        for address in ('http://site.example', 'https://127.0.0.1', 'https://u:p@site.example', 'https://site.example?token=x'):
            document = copy.deepcopy(self.document)
            document['sites']['jianpian']['baseUrl'] = address
            with self.subTest(address=address), self.assertRaises(ValueError):
                builtins.validate(document)

    def test_unknown_fields_and_unconsumed_rules_are_rejected(self):
        for field, value in [('script', 'remote'), ('mirrors', None), ('parserSources', ['../unsafe']), ('endpoints', {'other': 'https://other.example'})]:
            document = copy.deepcopy(self.document)
            document['sites']['netflixgc'][field] = value
            with self.subTest(field=field), self.assertRaises(ValueError):
                builtins.validate(document)


if __name__ == '__main__':
    unittest.main()
