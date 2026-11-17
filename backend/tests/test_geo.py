from app.services.geo import haversine_nm, nearest_on_route, sample_route


def test_haversine_one_degree_is_sixty_miles():
    assert abs(haversine_nm([0, 0], [1, 0]) - 60.0) < 0.2


def test_sample_route_midpoints():
    assert sample_route([[0, 0], [10, 0], [10, 10]], 2) == [[5.0, 0.0], [10.0, 5.0]]


def test_nearest_on_route_cross_track_and_progress():
    off, along = nearest_on_route([5, 1], [[0, 0], [10, 0], [10, 10]])
    assert abs(off - 60) < 1 and abs(along - 300) < 2