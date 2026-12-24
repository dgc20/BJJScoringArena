-- Submission types needed to import past results. Older write-ups don't always
-- say which heel hook or ankle lock it was; "(unspecified)" records that
-- honestly instead of guessing a variant.
insert into sub_type (family, name) values
    ('arm lock', 'choi bar'),
    ('leg lock', 'double trouble'),
    ('leg lock', 'heel hook (unspecified)'),
    ('leg lock', 'ankle lock (unspecified)')
on conflict (name) do nothing;
