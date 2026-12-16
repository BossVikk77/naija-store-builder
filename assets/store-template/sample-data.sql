-- Pretend products for trying the store on your computer. Never load this into a live store.
INSERT INTO products (id, name, category, description, specs, delivery) VALUES
 (1, 'Sample rechargeable fan', 'Home', 'Sample text. The owner''s own description goes here.', 'Size: 16 inches
Battery: TO CONFIRM', 'standard'),
 (2, 'Sample ankara fabric', 'Fabric', 'Sample text. Sold by the length shown.', 'Width: 46 inches', 'standard'),
 (3, 'Sample chest freezer', 'Home', 'Sample text for a large item with its own delivery fee.', 'Capacity: 200 litres', 'bulky'),
 (4, 'Sample cooking gas cylinder', 'Kitchen', 'Sample text for an item customers must collect.', 'Size: 12.5 kg', 'pickup'),
 (5, 'Sample industrial oven', 'Kitchen', 'Sample text for an item that needs a quote.', 'Trays: 6', 'ask'),
 (6, 'Sample stainless pot with a very long product name to test how it wraps', 'Kitchen', 'Sample text.', '', 'standard');
INSERT INTO variants (id, product_id, label, price_kobo, stock) VALUES
 (1, 1, '', 4550000, 8), (2, 2, '5 yards', 1200000, 10), (3, 2, '10 yards', 2250000, 1),
 (4, 3, '', 38500000, 3), (5, 4, '', 5200000, 6), (6, 5, '', 95000000, NULL), (7, 6, '', 1850000, 0);
INSERT INTO zones (id, state, name, fee_kobo, bulky_fee_kobo, time, pickup) VALUES
 (1, 'Pickup', 'Collect from our shop', 0, 0, 'Same day', 1),
 (2, 'Lagos', 'Ikeja and Maryland', 250000, 1500000, '1 to 2 working days', 0),
 (3, 'Lagos', 'Lekki and Ajah', 400000, 2000000, '1 to 2 working days', 0),
 (4, 'Oyo', 'Ibadan', 550000, NULL, '2 to 4 working days', 0);
