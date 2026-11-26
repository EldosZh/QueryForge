CREATE ROLE sample_reader LOGIN PASSWORD 'local-reader-password';
CREATE ROLE sample_writer LOGIN PASSWORD 'local-writer-password';
CREATE TABLE customers (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 name text NOT NULL,
 email text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE products (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 name text NOT NULL,
 price numeric(12,2) NOT NULL CHECK(price>=0),
 active boolean NOT NULL DEFAULT true
);
CREATE TABLE orders (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 customer_id bigint NOT NULL REFERENCES customers(id),
 status text NOT NULL DEFAULT 'pending',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE order_items (
 order_id bigint NOT NULL REFERENCES orders(id),
 product_id bigint NOT NULL REFERENCES products(id),
 quantity integer NOT NULL CHECK(quantity>0),
 PRIMARY KEY(order_id,product_id)
);
CREATE INDEX orders_customer_idx ON orders(customer_id);
COMMENT ON TABLE orders IS 'Customer orders in the local demonstration database';
INSERT INTO customers(name,email) VALUES ('Alex Rivera','alex@example.test'),('Sam Chen','sam@example.test'),('Jordan Ellis','jordan@example.test');
INSERT INTO products(name,price) VALUES ('Mechanical keyboard',129.00),('USB-C dock',89.50),('Monitor arm',64.00);
INSERT INTO orders(customer_id,status) VALUES (1,'completed'),(2,'processing'),(1,'pending');
INSERT INTO order_items VALUES (1,1,1),(1,2,1),(2,3,2),(3,2,1);
GRANT CONNECT ON DATABASE sample TO sample_reader,sample_writer;
GRANT USAGE ON SCHEMA public TO sample_reader,sample_writer;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO sample_reader,sample_writer;
GRANT INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO sample_writer;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO sample_writer;
ALTER ROLE sample_reader SET default_transaction_read_only=on;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO sample_reader;
