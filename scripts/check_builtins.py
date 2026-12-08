import json
import re
from pathlib import Path
from urllib.parse import urlsplit

from check_subscriptions import public_url, read_json

CATALOG_PATH = 'builtins/native-v1.json'
SOURCES = {'kanju51', 'jianpian', 'netflixgc'}


def validate(document):
    if (not isinstance(document, dict) or set(document) != {'version', 'sites'}
            or type(document['version']) is not int or document['version'] != 1
            or not isinstance(document['sites'], dict) or set(document['sites']) != SOURCES):
        raise ValueError('Invalid builtin source catalog')
    for source, site in document['sites'].items():
        if not isinstance(site, dict) or set(site) != {'baseUrl', 'mirrors', 'endpoints', 'parserSources'}:
            raise ValueError('Invalid builtin source fields')
        mirrors, endpoints, parsers = site['mirrors'], site['endpoints'], site['parserSources']
        if (not isinstance(mirrors, list) or len(mirrors) > 8 or not isinstance(endpoints, dict)
                or not isinstance(parsers, list) or len(parsers) > 32):
            raise ValueError('Invalid builtin rule bounds')
        expected = {'permanent'} if source == 'kanju51' else {'catalog', 'parser'} if source == 'netflixgc' else set()
        if set(endpoints) != expected or source != 'jianpian' and mirrors or source != 'netflixgc' and parsers:
            raise ValueError('Unsupported builtin rules')
        for address in [site['baseUrl'], *mirrors, *endpoints.values()]:
            parsed = public_url(address)
            if parsed.scheme != 'https' or parsed.query or parsed.port not in (None, 443):
                raise ValueError('Builtin endpoints require public HTTPS without query or credentials')
        for origin in [site['baseUrl'], *mirrors]:
            parsed = urlsplit(origin)
            if parsed.path not in ('', '/'):
                raise ValueError('Builtin origin must not contain a path')
            if source == 'kanju51' and not re.fullmatch(r'(?:www\.)?kanju(?:[1-9]|[1-9][0-9]|1[0-9]{2})\.com', parsed.hostname):
                raise ValueError('Unsupported kanju origin')
        if len(set([site['baseUrl'], *mirrors])) != len(mirrors) + 1:
            raise ValueError('Duplicate builtin mirrors')
        if source == 'netflixgc' and urlsplit(site['baseUrl']).netloc.lower() != urlsplit(endpoints['catalog']).netloc.lower():
            raise ValueError('Netflix catalog must stay same-origin')
        if any(not isinstance(value, str) or not re.fullmatch(r'[A-Za-z0-9_\-]{1,64}', value) for value in parsers) or len(set(parsers)) != len(parsers):
            raise ValueError('Invalid parser source identifiers')
    return document


def check(root):
    path = Path(root) / CATALOG_PATH
    if path.is_symlink():
        raise ValueError('Builtin catalog must not be a symbolic link')
    return validate(read_json(path, limit=16 * 1024))


if __name__ == '__main__':
    check(Path(__file__).resolve().parents[1])
    print('Builtin source catalog passed: 3 sources; no media addresses or credentials')
