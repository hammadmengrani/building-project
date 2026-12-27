import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from boq import boq_to_csv, generate_boq_bom
from raster2seq_processor import OUTPUT_JSON, process_image_json

ROOT = Path(__file__).resolve().parents[1]


class BoqAndRaster2SeqTests(unittest.TestCase):
    def test_boq_and_bom_generate_realistic_items_and_csv(self):
        scene = json.loads((ROOT / 'assets' / 'demo.json').read_text())
        report = generate_boq_bom(scene)
        self.assertIn('Concept estimate only', report['disclaimer'])
        self.assertGreater(report['summary']['total_floor_area_m2'], 0)
        self.assertGreater(report['summary']['cement_bags_50kg'], 0)
        self.assertGreater(report['summary']['bricks_est'], 0)
        self.assertGreater(report['summary']['total_electrical_conduit_m'], 0)
        self.assertGreater(report['summary']['total_plumbing_pipe_m'], 0)
        csv_text = boq_to_csv(report)
        self.assertIn('category,item,quantity,unit', csv_text)
        self.assertIn('RCC Concrete', csv_text)

    @unittest.skipUnless(OUTPUT_JSON.exists(), 'raster2seq image.json not present')
    def test_process_real_raster2seq_image_json(self):
        result = process_image_json(OUTPUT_JSON, plot_width_ft=33.0, plot_length_ft=40.0)
        self.assertEqual(9, len(result['rooms']))
        self.assertEqual(11, len(result['doors']))
        self.assertEqual(7, len(result['windows']))
        self.assertGreater(len(result['connections']), 0)
        self.assertEqual(33.0, result['project']['plot_width_ft'])
        self.assertEqual(40.0, result['project']['plot_length_ft'])


if __name__ == '__main__':
    unittest.main()
