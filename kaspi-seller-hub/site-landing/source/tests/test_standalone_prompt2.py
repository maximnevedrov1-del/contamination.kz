import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class StandalonePrompt2Tests(unittest.TestCase):
    def test_source_fonts_are_local_relative_and_swap(self):
        css = (ROOT / 'src' / 'fonts.css').read_text()
        self.assertEqual(css.count('font-display: swap'), 5)
        self.assertNotRegex(css, r'url\(/fonts/')
        self.assertEqual(len(re.findall(r"url\(['\"]?\.?/?fonts/manrope-\d+\.woff2", css)), 5)


if __name__ == '__main__':
    unittest.main()
