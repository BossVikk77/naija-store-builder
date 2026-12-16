-- Which option a photo shows, such as "2 burners". NULL means it's for the whole product.
ALTER TABLE photos ADD COLUMN variant_id INTEGER REFERENCES variants(id);
