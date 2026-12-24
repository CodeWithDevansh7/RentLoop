INSERT INTO colleges (name)
VALUES
    ('Delhi Technological University'),
    ('Netaji Subhas University of Technology'),
    ('Indraprastha Institute of Information Technology Delhi'),
    ('Indian Institute of Technology Delhi'),
    ('University of Delhi')
ON CONFLICT DO NOTHING;