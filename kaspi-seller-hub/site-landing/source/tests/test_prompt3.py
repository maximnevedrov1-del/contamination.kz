import json
import re
import unittest
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]


class Prompt3Tests(unittest.TestCase):
    def test_llms_describes_the_free_model(self):
        text = (ROOT / 'public' / 'llms.txt').read_text()
        self.assertIn('бесплатная цифровая платформа для малого и среднего бизнеса', text)
        self.assertIn('5 000 ₸ в месяц', text)
        self.assertIn('айына 5 000 ₸', text)
        for old in ['14 дней', '14 күн', '12 000', '20 000', '«Мульти»', '«Старт»']:
            self.assertNotIn(old, text)

    def test_index_has_absolute_social_preview_metadata_and_jsonld(self):
        html = (ROOT / 'index.html').read_text()
        for value in [
            'https://saudapulse.kz/',
            'https://saudapulse.kz/og.png',
            'og:type', 'og:locale', 'og:locale:alternate', 'og:image',
            'twitter:card', 'summary_large_image',
            'application/ld+json', 'SoftwareApplication', 'ИП «НЕВЕДРОВ»',
        ]:
            self.assertIn(value, html)
        self.assertNotIn('aggregateRating', html)
        self.assertEqual(html.count('application/ld+json'), 2)  # SoftwareApplication + FAQPage
        for block in re.findall(r'<script type="application/ld\+json">\s*(.*?)\s*</script>', html, re.S):
            json.loads(block)

    def test_og_png_has_required_dimensions_and_size(self):
        path = ROOT / 'public' / 'og.png'
        with Image.open(path) as image:
            self.assertEqual(image.size, (1200, 630))
        self.assertLessEqual(path.stat().st_size, 300 * 1024)

    def test_stale_project_copy_and_todo_are_removed(self):
        todo = ROOT / 'TODO.md'
        self.assertTrue(todo.exists())
        todo_text = todo.read_text()
        self.assertIn('SaudaPulse', todo_text)
        forbidden_product = 'Market' + 'Flow'
        self.assertNotIn(forbidden_product, todo_text)
        forbidden_terms = ['Alga' + 'Top', 'Zero-' + 'Knowledge']
        for directory in ['src', 'index.html', 'TODO.md']:
            base = ROOT / directory
            files = [base] if base.is_file() else list(base.rglob('*'))
            for path in files:
                if path.is_file() and path.suffix in {'.js', '.json', '.html', '.md'}:
                    text = path.read_text(errors='ignore')
                    self.assertNotIn(forbidden_product, text, str(path))
                    for term in forbidden_terms:
                        self.assertNotIn(term, text, str(path))


if __name__ == '__main__':
    unittest.main()
