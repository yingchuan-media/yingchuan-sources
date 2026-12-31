import copy
import unittest
import tempfile
import shutil
from pathlib import Path
from xml.etree import ElementTree

import check_plugins as plugins
from check_subscriptions import public_url, read_json

ROOT = Path(__file__).resolve().parents[1]


class ExtensionTests(unittest.TestCase):
    def test_reading_and_tool_contracts(self):
        for name, kind, required in (
            ('rss-reading', 'rss', ('feeds', 'articles', 'article')),
            ('rss-discovery', 'rss', ('feeds', 'articles', 'article')),
            ('rss-daily', 'rss', ('feeds', 'articles', 'article')),
            ('tool-query', 'tool', ('catalog',)),
            ('tool-calendar', 'tool', ('catalog',)),
            ('tool-weather', 'tool', ('catalog',)),
            ('tool-bangumi', 'tool', ('catalog',)),
        ):
            with self.subTest(name=name):
                bundle = read_json(ROOT / 'extensions' / f'{name}.ycplugin')
                manifest = plugins.validate_bundle(bundle)
                self.assertEqual(kind, manifest['type'])
                self.assertFalse(manifest['adult'])
                for cap in required:
                    broken = copy.deepcopy(bundle)
                    broken['manifest']['capabilities'].remove(cap)
                    with self.assertRaises(ValueError):
                        plugins.validate_bundle(broken)
                for value in ([None, True, 0, 2] if kind == 'tool' else [1]):
                    invalid = copy.deepcopy(bundle)
                    invalid['manifest']['toolApiVersion'] = value
                    with self.assertRaises(ValueError):
                        plugins.validate_bundle(invalid)

    def test_keep_optional_types_out_of_cross_platform_subscriptions(self):
        for path in [ROOT/'plugins/subscription.json', *(ROOT/'subscriptions').glob('*.json')]:
            for item in read_json(path)['plugins']:
                self.assertNotIn(item['type'], ('rss', 'tool'), item['id'])

    def test_reading_opml(self):
        for name in ('reading', 'daily'):
            with self.subTest(name=name):
                self.check_opml(ROOT / 'feeds' / f'{name}.opml')

    def check_opml(self, path):
        raw = path.read_text(encoding='utf-8')
        self.assertNotRegex(raw.upper(), r'<!DOCTYPE|<!ENTITY')
        root = ElementTree.fromstring(raw)
        urls = set()
        for row in root.findall('./body/outline/outline'):
            self.assertTrue(row.get('text'))
            url = row.get('xmlUrl')
            self.assertEqual('https', public_url(url).scheme)
            self.assertNotIn(url, urls)
            urls.add(url)
        self.assertTrue(urls)
        self.assertEqual(len(urls), len(root.findall('.//outline[@xmlUrl]')))

    def test_standalone_files_are_checked_even_outside_subscriptions(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in ('plugins', 'subscriptions'):
                shutil.copytree(ROOT / name, root / name)
            extensions = root / 'extensions'
            extensions.write_text('invalid', encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'directory'):
                plugins.check(root)
            extensions.unlink()
            extensions.mkdir()
            src = ROOT / 'extensions/rss-reading.ycplugin'
            shutil.copyfile(src, extensions / src.name)
            shutil.copyfile(src, extensions / 'rss-copy.ycplugin')
            with self.assertRaisesRegex(ValueError, 'Duplicate standalone'):
                plugins.check(root)
            (extensions / 'rss-copy.ycplugin').unlink()
            shutil.copyfile(ROOT / 'plugins/video-acfun.ycplugin', extensions / 'video.ycplugin')
            with self.assertRaisesRegex(ValueError, 'Unexpected standalone'):
                plugins.check(root)
